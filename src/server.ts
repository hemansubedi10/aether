#!/usr/bin/env node
// Aether gateway server: OpenAI + Anthropic compatible chat endpoints plus
// the local provider-management API used by the dashboard (src/dashboard.ts).
//
// Semantics used consistently across every endpoint:
//   keyConfigured - a key is stored on this machine or present in the env
//   routable      - enabled, in the active routing set, and able to answer
//                   (local/mock, or a cloud provider with a key configured)
//   healthy       - last live probe result; null when never probed.
//                   A configured key does NOT imply healthy.
// Key values are never returned, logged, or included in activity entries.
import * as http from "node:http";
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { fileURLToPath } from "node:url";
import { RouterEngine } from "./router-engine.js";
import type { ChatChunk, ProviderConfig } from "./types.js";
import { DASHBOARD_HTML } from "./dashboard.js";
import { PROVIDER_REGISTRY } from "./providers/registry.js";
import { createProvider } from "./providers/index.js";
import { ENV_MAP } from "./keys.js";
import { ComboManager, ROUTING_STRATEGIES, isRoutingStrategy, resolveCombo } from "./combos.js";
import { providerFreeAccess, FREE_ACCESS_LABEL } from "./providers/registry.js";
import { generateToolConfig, TOOL_NAMES } from "./toolconfig.js";
import { isCompressionLevel } from "./tokensaver.js";
import { CostTracker } from "./cost.js";

export interface ServerOptions {
  port?: number;
  host?: string;
  engine?: RouterEngine;
}

class HttpError extends Error {
  constructor(public status: number, message: string, public type = "invalid_request_error") {
    super(message);
  }
}

// Official pages where a user creates a key on the provider's own site.
// Only providers whose key page is well known are listed; the rest get null
// and the dashboard simply shows no link instead of guessing a URL.
const SIGNUP_URLS: Record<string, string> = {
  "ollama-local": "https://ollama.com/download",
  "openrouter-free": "https://openrouter.ai/keys",
  groq: "https://console.groq.com/keys",
  gemini: "https://aistudio.google.com/apikey",
  mistral: "https://console.mistral.ai/api-keys",
  cerebras: "https://cloud.cerebras.ai",
  nvidia: "https://build.nvidia.com",
  huggingface: "https://huggingface.co/settings/tokens",
  together: "https://api.together.ai/settings/api-keys",
  fireworks: "https://fireworks.ai/account/api-keys",
  deepseek: "https://platform.deepseek.com/api_keys",
  cohere: "https://dashboard.cohere.com/api-keys",
  xai: "https://console.x.ai",
  voyage: "https://dashboard.voyageai.com",
  cloudflare: "https://dash.cloudflare.com/profile/api-tokens",
};

const DISPLAY_NAMES: Record<string, string> = {
  "ollama-local": "Ollama (local)",
  "openrouter-free": "OpenRouter",
  "openai-compatible": "OpenAI-compatible (custom)",
  "aether-mock": "Aether Mock",
  groq: "Groq",
  mistral: "Mistral AI",
  cohere: "Cohere",
  huggingface: "Hugging Face",
  fireworks: "Fireworks AI",
  together: "Together AI",
  deepseek: "DeepSeek",
  gemini: "Google Gemini",
  xai: "xAI",
  perplexity: "Perplexity",
  cerebras: "Cerebras",
  cloudflare: "Cloudflare Workers AI",
  nvidia: "NVIDIA NIM",
  voyage: "Voyage AI",
  jina: "Jina AI",
  parasail: "Parasail",
  featherless: "Featherless",
  "github-models": "GitHub Models",
  siliconflow: "SiliconFlow",
  glm: "GLM (Zhipu)",
  dashscope: "Qwen (DashScope)",
  sambanova: "SambaNova",
  novita: "Novita AI",
  moonshot: "Moonshot Kimi",
  minimax: "MiniMax",
  stepfun: "StepFun",
  lmstudio: "LM Studio (local)",
  llamacpp: "llama.cpp (local)",
  vllm: "vLLM (local)",
};

function readVersion(): string | null {
  try {
    const pkgPath = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "package.json");
    const pkg = JSON.parse(fs.readFileSync(pkgPath, "utf8"));
    return typeof pkg.version === "string" ? pkg.version : null;
  } catch {
    return null;
  }
}
const VERSION = readVersion();

function parseJsonBody(req: http.IncomingMessage, maxBytes: number): Promise<any> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    let size = 0;
    req.on("data", (c: Buffer) => {
      size += c.length;
      if (size > maxBytes) {
        reject(new HttpError(413, `Request body too large (limit ${maxBytes} bytes)`, "payload_too_large"));
        req.destroy();
        return;
      }
      chunks.push(c);
    });
    req.on("end", () => {
      const raw = Buffer.concat(chunks).toString("utf8").trim();
      if (!raw) return resolve({});
      try {
        resolve(JSON.parse(raw));
      } catch {
        reject(new HttpError(400, "Invalid JSON body"));
      }
    });
    req.on("error", reject);
  });
}

function sendJson(res: http.ServerResponse, status: number, body: unknown): void {
  if (res.writableEnded) return;
  const payload = JSON.stringify(body);
  res.writeHead(status, {
    "Content-Type": "application/json",
    "Content-Length": Buffer.byteLength(payload).toString(),
    "Cache-Control": "no-store",
  });
  res.end(payload);
}

function sendError(res: http.ServerResponse, status: number, message: string, type = "invalid_request_error"): void {
  sendJson(res, status, { error: { message, type } });
}

function sendSSE(res: http.ServerResponse, chunk: ChatChunk): void {
  res.write(`data: ${JSON.stringify(chunk)}\n\n`);
}

async function writeSSEStream(
  res: http.ServerResponse,
  gen: AsyncGenerator<ChatChunk>
): Promise<{ usage?: { input_tokens: number; output_tokens: number }; sawError: boolean }> {
  let usage: { input_tokens: number; output_tokens: number } | undefined;
  let sawError = false;
  try {
    for await (const chunk of gen) {
      if (res.writableEnded) break;
      if (chunk.type === "done" && chunk.usage) usage = chunk.usage;
      if (chunk.type === "error") sawError = true;
      sendSSE(res, chunk);
    }
  } finally {
    if (!res.writableEnded) {
      res.write("data: [DONE]\n\n");
      res.end();
    }
  }
  return { usage, sawError };
}

export const AUTO_VARIANTS = ["auto", "auto/fast", "auto/cheap", "auto/free", "auto/local", "auto/balanced"];

function modelsToList(models: Record<string, string[]>) {
  const data: { id: string; object: string; owned_by?: string }[] = [];
  for (const [provider, list] of Object.entries(models)) {
    for (const id of list) data.push({ id, object: "model", owned_by: provider });
  }
  const combos = ComboManager.instance().list().map((c) => ({
    id: `combo:${c.name}`, object: "model", owned_by: "aether-combo",
  }));
  const autos = AUTO_VARIANTS.map((id) => ({ id, object: "model", owned_by: "aether" }));
  return { object: "list", data: [...autos, ...combos, ...data] };
}

// ---------------------------------------------------------------------------
// Catalog view: every provider Aether knows about (registry + mock when
// AETHER_MOCK=1), merged with the engine's active routing set. The dashboard
// always shows the full catalog even after a combo narrows active routing.
// ---------------------------------------------------------------------------

interface CatalogEntry {
  name: string;
  type: ProviderConfig["type"];
  baseURL: string;
  models: string[];
  priority: number;
  enabled: boolean;
  maxRetries: number;
  timeoutMs: number;
  inActiveRouting: boolean;
  kind: "chat" | "embedding";
  requiresKeyOverride?: boolean;
  signupUrl?: string;
  notes?: string;
  freeAccess: string;
}

function catalogEntries(engine: RouterEngine): CatalogEntry[] {
  const active = new Map(engine.configs_.map((c) => [c.name, c]));
  const entries: CatalogEntry[] = PROVIDER_REGISTRY.map((p) => {
    const cfg = active.get(p.name);
    return {
      name: p.name,
      type: p.type,
      baseURL: cfg?.baseURL ?? p.baseURL,
      models: cfg?.models ?? p.models,
      priority: cfg?.priority ?? p.priority,
      enabled: cfg?.enabled ?? p.enabled,
      maxRetries: cfg?.maxRetries ?? p.maxRetries,
      timeoutMs: cfg?.timeoutMs ?? p.timeoutMs,
      inActiveRouting: Boolean(cfg),
      kind: p.kind ?? "chat",
      requiresKeyOverride: p.requiresKey,
      signupUrl: p.signupUrl,
      notes: p.notes,
      freeAccess: providerFreeAccess(p),
    };
  });
  for (const cfg of engine.configs_) {
    if (!entries.some((e) => e.name === cfg.name)) {
      entries.push({
        name: cfg.name, type: cfg.type, baseURL: cfg.baseURL, models: cfg.models,
        priority: cfg.priority, enabled: cfg.enabled, maxRetries: cfg.maxRetries,
        timeoutMs: cfg.timeoutMs, inActiveRouting: true, kind: "chat",
        freeAccess: cfg.type === "mock" || cfg.type === "ollama" ? "local" : "unknown",
      });
    }
  }
  return entries.sort((a, b) => a.priority - b.priority || a.name.localeCompare(b.name));
}

type KeySource = "stored" | "environment" | "none" | "not-required";

function keyInfo(engine: RouterEngine, entry: CatalogEntry): {
  requiresKey: boolean; keyConfigured: boolean; keySource: KeySource; envVar: string | null;
} {
  const requiresKey = entry.requiresKeyOverride ?? (entry.type !== "ollama" && entry.type !== "mock");
  const envVar = ENV_MAP[entry.name] ?? null;
  if (!requiresKey) return { requiresKey, keyConfigured: false, keySource: "not-required", envVar };
  const envValue = envVar ? process.env[envVar] : undefined;
  if (envValue && envValue.trim()) {
    return { requiresKey, keyConfigured: true, keySource: "environment", envVar };
  }
  const cfg = engine.configs_.find((c) => c.name === entry.name);
  if (engine.keys.has(entry.name) || cfg?.apiKey) {
    return { requiresKey, keyConfigured: true, keySource: "stored", envVar };
  }
  return { requiresKey, keyConfigured: false, keySource: "none", envVar };
}

function isRoutable(engine: RouterEngine, entry: CatalogEntry): boolean {
  if (!entry.enabled || !entry.inActiveRouting || entry.kind === "embedding") return false;
  if (entry.type !== "mock" && !entry.baseURL) return false;
  const k = keyInfo(engine, entry);
  return !k.requiresKey || k.keyConfigured;
}

interface HealthRecord {
  healthy: boolean;
  checkedAt: number;
  lastError: string | null;
  latencyMs: number | null;
  circuitOpen: boolean;
  failures: number;
  source: "probe" | "test";
}

interface ActivityEntry {
  id: number;
  ts: number;
  type: string;
  provider: string | null;
  model: string | null;
  ok: boolean;
  latencyMs: number | null;
  message: string;
}

function aetherPaths(): Record<string, string> {
  const dir = path.join(os.homedir(), ".aether");
  return {
    configDir: dir,
    keys: path.join(dir, "keys.json"),
    combos: path.join(dir, "combos.json"),
    cost: path.join(dir, "cost.json"),
    config: path.join(dir, "config.json"),
    settings: path.join(dir, "settings.json"),
  };
}

function readFileConfig(): { defaultModel: string | null; activeProvider: string | null } {
  try {
    const raw = fs.readFileSync(aetherPaths().config, "utf8");
    const obj = JSON.parse(raw);
    return {
      defaultModel: typeof obj?.defaultModel === "string" ? obj.defaultModel : null,
      activeProvider: typeof obj?.activeProvider === "string" ? obj.activeProvider : null,
    };
  } catch {
    return { defaultModel: null, activeProvider: null };
  }
}

export function createServer(opts: ServerOptions = {}): http.Server {
  const engine = opts.engine ?? new RouterEngine();
  const startedAt = Date.now();

  // In-memory activity ring buffer. Never stores prompts or key values.
  const activity: ActivityEntry[] = [];
  let activitySeq = 0;
  const logActivity = (
    type: string, ok: boolean, message: string,
    extra: { provider?: string | null; model?: string | null; latencyMs?: number | null } = {}
  ): void => {
    activity.push({
      id: ++activitySeq, ts: Date.now(), type, ok, message,
      provider: extra.provider ?? null, model: extra.model ?? null,
      latencyMs: extra.latencyMs ?? null,
    });
    if (activity.length > 200) activity.splice(0, activity.length - 200);
  };
  logActivity("server", true, "Gateway started");

  // Cached live health probes so dashboard refreshes stay fast. A probe hits
  // each routable provider's health endpoint in parallel (5s timeout each).
  const healthCache = new Map<string, HealthRecord>();
  let lastProbeAt = 0;
  async function probeHealth(force = false): Promise<void> {
    const routable = catalogEntries(engine).filter((e) => isRoutable(engine, e));
    const fresh = Date.now() - lastProbeAt < 10_000;
    if (!force && fresh && routable.every((e) => healthCache.has(e.name))) return;
    const results = await engine.healthAll();
    const now = Date.now();
    for (const r of results as any[]) {
      if (r.healthy === null || r.healthy === undefined) continue; // never checked != unhealthy
      const prev = healthCache.get(r.provider);
      const checked = r.lastChecked ?? r.lastCheck;
      healthCache.set(r.provider, {
        healthy: Boolean(r.healthy),
        checkedAt: typeof checked === "number" && checked > 0 ? checked : now,
        lastError: r.healthy ? null : (typeof r.lastError === "string" ? r.lastError : "unhealthy"),
        latencyMs: typeof r.latencyMs === "number" ? r.latencyMs : (prev?.source === "test" ? prev.latencyMs : null),
        circuitOpen: Boolean(r.circuitOpen),
        failures: typeof r.failures === "number" ? r.failures : 0,
        source: "probe",
      });
    }
    lastProbeAt = now;
  }

  function providerView(entry: CatalogEntry, usageByProvider?: Map<string, any>) {
    const k = keyInfo(engine, entry);
    const routable = isRoutable(engine, entry);
    const health = healthCache.get(entry.name);
    const healthy = health ? health.healthy : null;
    return {
      name: entry.name,
      displayName: DISPLAY_NAMES[entry.name] ?? entry.name,
      type: entry.type,
      isMock: entry.type === "mock",
      isLocal: entry.type === "ollama",
      enabled: entry.enabled,
      priority: entry.priority,
      baseURL: entry.baseURL || null,
      models: entry.models,
      modelCount: entry.models.length,
      requiresKey: k.requiresKey,
      keyConfigured: k.keyConfigured,
      keySource: k.keySource,
      envVar: k.envVar,
      inActiveRouting: entry.inActiveRouting,
      routable,
      healthy,
      healthCheckedAt: health?.checkedAt ?? null,
      lastError: health && !health.healthy ? health.lastError : null,
      latencyMs: health?.latencyMs ?? null,
      circuitOpen: health?.circuitOpen ?? false,
      // Deprecated alias kept for older clients: "connected" now means a live
      // probe actually succeeded, not merely that a key exists.
      connected: healthy === true,
      kind: entry.kind,
      freeAccess: entry.freeAccess,
      freeAccessLabel: FREE_ACCESS_LABEL[entry.freeAccess as keyof typeof FREE_ACCESS_LABEL] ?? entry.freeAccess,
      usage: (() => {
        const u = usageByProvider?.get(entry.name);
        return {
          requests: u?.requests ?? 0,
          inputTokens: u?.inputTokens ?? 0,
          outputTokens: u?.outputTokens ?? 0,
          costUsd: u?.cost ?? 0,
          lastUsedAt: u?.lastUsedAt ?? null,
          // Providers do not report remaining quota to Aether; never invent it.
          quotaKnown: false,
          quotaRemaining: null as number | null,
        };
      })(),
      notes: entry.notes ?? null,
      signupUrl: entry.signupUrl ?? SIGNUP_URLS[entry.name] ?? null,
    };
  }

  function summary(views: ReturnType<typeof providerView>[]) {
    const routable = views.filter((v) => v.routable);
    const healthy = routable.filter((v) => v.healthy === true).length;
    const unhealthy = routable.filter((v) => v.healthy === false).length;
    return {
      catalogProviders: views.length,
      enabledProviders: views.filter((v) => v.enabled).length,
      keyConfigured: views.filter((v) => v.keyConfigured).length,
      routable: routable.length,
      healthy,
      unhealthy,
      unchecked: routable.length - healthy - unhealthy,
      catalogModels: views.reduce((n, v) => n + v.modelCount, 0),
      routableModels: routable.reduce((n, v) => n + v.modelCount, 0),
    };
  }

  function usageView() {
    const tracker = CostTracker.load();
    const records = tracker.getSummary();
    const totals = records.reduce(
      (acc, r) => ({
        requests: acc.requests + r.requests,
        inputTokens: acc.inputTokens + r.inputTokens,
        outputTokens: acc.outputTokens + r.outputTokens,
        costUsd: acc.costUsd + r.cost,
      }),
      { requests: 0, inputTokens: 0, outputTokens: 0, costUsd: 0 }
    );
    const byProviderMap = new Map<string, any>();
    for (const r of records) {
      const agg = byProviderMap.get(r.provider) ?? {
        provider: r.provider, requests: 0, inputTokens: 0, outputTokens: 0, cost: 0, lastUsedAt: null,
      };
      agg.requests += r.requests; agg.inputTokens += r.inputTokens;
      agg.outputTokens += r.outputTokens; agg.cost += r.cost;
      if (r.lastUsedAt && (!agg.lastUsedAt || r.lastUsedAt > agg.lastUsedAt)) agg.lastUsedAt = r.lastUsedAt;
      byProviderMap.set(r.provider, agg);
    }
    return {
      records,
      byProvider: [...byProviderMap.values()].sort((a, b) => b.requests - a.requests),
      totals,
      note: "Recorded from gateway and CLI requests on this machine. Cost is an estimate from built-in per-token prices (free/local providers are priced at $0); it is not a bill from any provider.",
    };
  }

  // Serialize cost-file writes so concurrent chats do not clobber each other.
  let costChain: Promise<void> = Promise.resolve();
  function recordUsage(provider: string, model: string, usage: any): void {
    if (!usage) return;
    const input = Number(usage.input_tokens ?? usage.prompt_tokens ?? 0) || 0;
    const output = Number(usage.output_tokens ?? usage.completion_tokens ?? 0) || 0;
    costChain = costChain.then(() => {
      try {
        const tracker = CostTracker.load();
        tracker.record(provider, model, input, output);
        CostTracker.save(tracker);
      } catch {
        // Usage tracking must never break a chat response.
      }
    });
  }

  async function statusPayload(req: http.IncomingMessage, forceProbe = false) {
    await probeHealth(forceProbe);
    const usage = usageView();
    const usageMap = new Map(usage.byProvider.map((u: any) => [u.provider, u]));
    const views = catalogEntries(engine).map((e) => providerView(e, usageMap));
    const host = req.headers.host ?? "localhost";
    const activeComboName = effectiveActiveCombo();
    return {
      ok: true,
      version: VERSION,
      mock: process.env.AETHER_MOCK === "1",
      startedAt,
      uptimeMs: Date.now() - startedAt,
      gateway: {
        baseUrl: `http://${host}`,
        openAiBaseUrl: `http://${host}/v1`,
        anthropicBaseUrl: `http://${host}`,
        dashboardUrl: `http://${host}/dashboard`,
        defaultModel: "auto",
      },
      summary: summary(views),
      providers: views,
      // Back-compat minimal catalog for older dashboard builds.
      catalog: views.map((v) => ({
        name: v.name, type: v.type, keyConfigured: v.keyConfigured,
        routable: v.routable, healthy: v.healthy, connected: v.connected,
      })),
      models: ["auto", ...views.filter((v) => v.routable).flatMap((v) => v.models)],
      usage: { requests: usage.totals.requests, totalCostUsd: usage.totals.costUsd },
      activeCombo: activeComboName,
      activeModel: engine.activeModel ?? null,
      routing: engine.getRoutingInfo(),
      strategies: ROUTING_STRATEGIES,
      combos: ComboManager.instance().list().map((c) => ({
        name: c.name, strategy: c.strategy, providers: c.providers.length, default: Boolean(c.default),
      })),
      freeTiers: {
        freeProviders: views.filter((v) => ["local", "free", "free-credits"].includes(v.freeAccess)).length,
        connectedFree: views.filter((v) => ["local", "free", "free-credits"].includes(v.freeAccess) && (v.keyConfigured || !v.requiresKey) && v.enabled).length,
        note: "Counts are from the Aether catalog on this machine. Remaining quota is not reported by providers, so it is shown as unknown, never estimated.",
      },
    };
  }

  function findEntry(name: string): CatalogEntry | undefined {
    return catalogEntries(engine).find((e) => e.name === name);
  }

  // The combo this gateway process has applied, if any. Tracked here because
  // restoring full routing (engine.resetProviders) does not clear the combo
  // manager's in-memory selection.
  let activeComboOverride: string | null | undefined = undefined;
  function effectiveActiveCombo(): string | null {
    return activeComboOverride !== undefined
      ? activeComboOverride
      : ComboManager.instance().getActive()?.name ?? null;
  }

  /** Resolve a requested model id into router options:
   *  auto / auto/fast|cheap|free|local|balanced, combo:<name> or a bare
   *  combo name, or a plain model id. Previously the gateway ignored the
   *  model field entirely. */
  function routeOptsForModel(model: unknown, req?: http.IncomingMessage): any {
    const compressionHeader = req?.headers["x-aether-compression"];
    const compression = isCompressionLevel(compressionHeader) ? compressionHeader : undefined;
    const m = typeof model === "string" ? model.trim() : "";
    const base: any = compression ? { compression } : {};
    if (!m || m === "auto") return base;
    if (m === "auto/fast") return { ...base, strategy: "fastest" };
    if (m === "auto/cheap") return { ...base, strategy: "cheapest" };
    if (m === "auto/free") return { ...base, strategy: "free-first" };
    if (m === "auto/balanced") return { ...base, strategy: "round-robin", comboName: "auto" };
    if (m === "auto/local") {
      const locals = catalogEntries(engine)
        .filter((e) => e.freeAccess === "local" && e.enabled && e.kind === "chat")
        .map((e) => e.name);
      return { ...base, providers: locals.length ? locals : ["ollama-local"], strategy: "priority" };
    }
    const comboName = m.startsWith("combo:") ? m.slice(6) : m;
    const combo = ComboManager.instance().get(comboName);
    if (combo) {
      const resolved = resolveCombo(combo, (n) => engine.keys.has(n));
      const providerModels: Record<string, string> = {};
      for (const rp of resolved.providers) if (rp.known && rp.model) providerModels[rp.name] = rp.model;
      const providers = resolved.providers.filter((rp) => rp.known).map((rp) => rp.name);
      // Mock mode only: keep the labeled offline mock reachable through
      // combos so routing/strategies are demonstrable with no keys.
      if (process.env.AETHER_MOCK === "1" && !providers.includes("aether-mock")) providers.push("aether-mock");
      return {
        ...base,
        providers,
        providerModels,
        strategy: combo.strategy,
        comboName: combo.name,
      };
    }
    return { ...base, model: m };
  }

  // Opt-in response cache (x-aether-cache: 1), 60s, non-streaming only.
  const responseCache = new Map<string, { at: number; body: any }>();

  // engine.setKey only accepts providers in the active routing set; a key for
  // a catalog provider excluded by the selected combo is saved directly to
  // the key store and takes effect when routing includes it again.
  function setKeySafe(name: string, key: string): void {
    if (engine.configs_.some((c) => c.name === name)) engine.setKey(name, key);
    else engine.keys.set(name, key);
  }

  // Management mutations are local-only: a cross-site web page must not be
  // able to save/delete keys by POSTing to the gateway. Same-origin dashboard
  // requests and non-browser tools (no Origin header) are allowed.
  function assertLocalMutation(req: http.IncomingMessage): void {
    const fetchSite = req.headers["sec-fetch-site"];
    if (typeof fetchSite === "string" && fetchSite === "cross-site") {
      throw new HttpError(403, "Cross-site management requests are blocked", "forbidden");
    }
    const origin = req.headers.origin;
    if (typeof origin === "string" && origin) {
      let originHost = "";
      try { originHost = new URL(origin).host; } catch { /* fall through */ }
      if (!originHost || originHost !== req.headers.host) {
        throw new HttpError(403, "Cross-origin management requests are blocked", "forbidden");
      }
    }
  }

  async function saveKey(name: string, rawKey: unknown): Promise<{ status: number; body: any }> {
    const entry = findEntry(name);
    if (!entry) throw new HttpError(404, `Unknown provider: ${name}`, "not_found_error");
    const k = keyInfo(engine, entry);
    if (!k.requiresKey) {
      throw new HttpError(400, `${entry.name} does not use an API key (${entry.type === "mock" ? "offline mock provider" : "local provider"})`);
    }
    if (typeof rawKey !== "string") throw new HttpError(400, "key must be a string");
    const key = rawKey.trim();
    if (key.length < 4 || key.length > 4096) {
      throw new HttpError(400, "key must be between 4 and 4096 characters");
    }
    if (/\s/.test(key)) throw new HttpError(400, "key must not contain whitespace");
    setKeySafe(name, key);
    healthCache.delete(name);
    engine.healthTracker.reset(name);
    logActivity("provider.key_saved", true, `API key saved for ${name} (stored only on this machine)`, { provider: name });
    const after = providerView(findEntry(name)!);
    const warnings: string[] = [];
    if (k.keySource === "environment") {
      warnings.push(`Environment variable ${k.envVar} is also set; it will take precedence again after a restart.`);
    }
    if (!entry.enabled) warnings.push(`${name} is disabled in the provider catalog, so it will not receive traffic even with a key.`);
    else if (!entry.baseURL) warnings.push(`${name} has no base URL in the provider catalog, so it cannot be called yet.`);
    else if (!entry.inActiveRouting) warnings.push(`${name} is not in the active routing set (a combo is selected); the key is saved and applies when routing includes it again.`);
    return {
      status: 200,
      body: {
        ok: true, provider: after, warnings,
        message: `${name} key saved. Key stored only on this machine (~/.aether/keys.json). Use Test to verify it works.`,
      },
    };
  }

  const server = http.createServer(async (req, res) => {
    const url = new URL(req.url ?? "/", `http://${req.headers.host ?? "localhost"}`);
    const pathname = url.pathname;
    const method = req.method ?? "GET";

    res.setHeader("Access-Control-Allow-Origin", "*");
    res.setHeader("Access-Control-Allow-Methods", "GET, POST, DELETE, OPTIONS");
    res.setHeader("Access-Control-Allow-Headers", "Content-Type, Authorization");

    if (method === "OPTIONS") {
      res.writeHead(204);
      res.end();
      return;
    }

    try {
      // --- Dashboard -------------------------------------------------------
      if ((method === "GET" || method === "HEAD") && (pathname === "/" || pathname === "/dashboard")) {
        res.writeHead(200, {
          "Content-Type": "text/html; charset=utf-8",
          "Content-Length": Buffer.byteLength(DASHBOARD_HTML).toString(),
          "Cache-Control": "no-store",
        });
        res.end(method === "HEAD" ? undefined : DASHBOARD_HTML);
        return;
      }
      if (method === "GET" && pathname === "/favicon.ico") {
        res.writeHead(204);
        res.end();
        return;
      }

      // --- Management API --------------------------------------------------
      if (method === "GET" && pathname === "/api/status") {
        return sendJson(res, 200, await statusPayload(req, url.searchParams.get("refresh") === "1"));
      }

      if (method === "GET" && pathname === "/api/providers") {
        await probeHealth(url.searchParams.get("refresh") === "1");
        const views = catalogEntries(engine).map((e) => providerView(e));
        return sendJson(res, 200, { providers: views, summary: summary(views) });
      }

      if (method === "GET" && pathname === "/api/catalog") {
        const views = catalogEntries(engine).map((e) => providerView(e));
        return sendJson(res, 200, {
          providers: views.map((v) => ({
            name: v.name, type: v.type, signup: v.signupUrl,
            keyConfigured: v.keyConfigured, routable: v.routable,
            healthy: v.healthy, connected: v.connected,
          })),
        });
      }

      if (method === "GET" && pathname === "/api/free-tiers") {
        await probeHealth(url.searchParams.get("refresh") === "1");
        const usage = usageView();
        const usageMap = new Map(usage.byProvider.map((u: any) => [u.provider, u]));
        const views = catalogEntries(engine).map((e) => providerView(e, usageMap));
        const free = views.filter((v) => ["local", "free", "free-credits"].includes(v.freeAccess));
        return sendJson(res, 200, {
          providers: free,
          summary: {
            catalogFree: free.length,
            connected: free.filter((v) => v.enabled && (v.keyConfigured || !v.requiresKey)).length,
            routable: free.filter((v) => v.routable).length,
            healthy: free.filter((v) => v.healthy === true).length,
            recordedRequests: free.reduce((n, v) => n + v.usage.requests, 0),
            recordedTokens: free.reduce((n, v) => n + v.usage.inputTokens + v.usage.outputTokens, 0),
          },
          note: "Free-access classes are Aether catalog labels (local / free tier / free credits). Usage is recorded locally. Providers do not report remaining quota to Aether, so remaining is unknown — never estimated or invented.",
        });
      }

      if (method === "GET" && pathname === "/api/tool-configs") {
        const host = req.headers.host ?? "localhost:31415";
        const model = url.searchParams.get("model") ?? "auto";
        return sendJson(res, 200, {
          tools: TOOL_NAMES.map((tool) => generateToolConfig(tool, { baseUrl: `http://${host}`, model })),
        });
      }
      const toolConfigMatch = pathname.match(/^\/api\/tool-configs\/([^/]+)$/);
      if (method === "GET" && toolConfigMatch) {
        const tool = decodeURIComponent(toolConfigMatch[1]).toLowerCase();
        if (!(TOOL_NAMES as readonly string[]).includes(tool)) {
          throw new HttpError(404, `Unknown tool: ${tool}. Known: ${TOOL_NAMES.join(", ")}`, "not_found_error");
        }
        const host = req.headers.host ?? "localhost:31415";
        return sendJson(res, 200, generateToolConfig(tool, {
          baseUrl: `http://${host}`, model: url.searchParams.get("model") ?? "auto",
        }));
      }

      const providerMatch = pathname.match(/^\/api\/providers\/([^/]+)\/(key|test)$/);
      if (providerMatch) {
        const name = decodeURIComponent(providerMatch[1]);
        const action = providerMatch[2];
        assertLocalMutation(req);
        if (action === "key" && method === "POST") {
          const body = await parseJsonBody(req, 64 * 1024);
          const result = await saveKey(name, body?.key);
          return sendJson(res, result.status, result.body);
        }
        if (action === "key" && method === "DELETE") {
          const entry = findEntry(name);
          if (!entry) throw new HttpError(404, `Unknown provider: ${name}`, "not_found_error");
          const k = keyInfo(engine, entry);
          if (!k.requiresKey) throw new HttpError(400, `${name} does not use an API key`);
          if (k.keySource === "environment") {
            throw new HttpError(409, `The key for ${name} comes from environment variable ${k.envVar}. Unset it and restart the gateway to disconnect; nothing was deleted.`, "conflict");
          }
          if (k.keySource === "none") {
            return sendJson(res, 200, { ok: true, provider: providerView(entry), message: `No stored key for ${name}; nothing to delete.` });
          }
          setKeySafe(name, "");
          healthCache.delete(name);
          engine.healthTracker.reset(name);
          logActivity("provider.key_deleted", true, `Stored API key deleted for ${name}`, { provider: name });
          return sendJson(res, 200, {
            ok: true, provider: providerView(findEntry(name)!),
            message: `${name} disconnected. Stored key deleted from this machine.`,
          });
        }
        if (action === "test" && method === "POST") {
          const entry = findEntry(name);
          if (!entry) throw new HttpError(404, `Unknown provider: ${name}`, "not_found_error");
          const k = keyInfo(engine, entry);
          const started = Date.now();
          let healthy = false;
          let error: string | null = null;
          if (k.requiresKey && !k.keyConfigured) {
            error = "No API key configured. Connect a key first, then test.";
          } else if (entry.type !== "mock" && !entry.baseURL) {
            error = "No base URL is configured for this provider in the catalog, so it cannot be called.";
          } else {
            try {
              const cfg: ProviderConfig = {
                name: entry.name, type: entry.type, baseURL: entry.baseURL,
                apiKey: engine.keys.get(entry.name) ??
                  engine.configs_.find((c) => c.name === entry.name)?.apiKey,
                models: entry.models, priority: entry.priority, enabled: entry.enabled,
                maxRetries: entry.maxRetries, timeoutMs: Math.min(entry.timeoutMs, 10_000),
              };
              const provider = await createProvider(cfg);
              const status = await provider.health();
              healthy = Boolean(status.healthy);
              error = healthy ? null : (status.lastError ?? "Provider reported unhealthy");
            } catch (err) {
              error = (err as Error).message;
            }
          }
          const latencyMs = Date.now() - started;
          healthCache.set(name, {
            healthy, checkedAt: Date.now(), lastError: error, latencyMs,
            circuitOpen: false, failures: healthy ? 0 : 1, source: "test",
          });
          if (isRoutable(engine, entry)) {
            if (healthy) engine.healthTracker.recordSuccess(name);
            else engine.healthTracker.recordFailure(name, error ?? undefined);
          }
          logActivity("provider.test", healthy,
            healthy ? `${name} health test passed` : `${name} health test failed: ${error}`,
            { provider: name, latencyMs });
          return sendJson(res, 200, {
            ok: true, provider: providerView(findEntry(name)!),
            healthy, error, latencyMs, checkedAt: Date.now(),
            message: healthy ? `${name} is reachable and healthy.` : `${name} test failed: ${error}`,
          });
        }
        throw new HttpError(405, `Method not allowed: ${method} ${pathname}`, "method_not_allowed");
      }

      if (method === "POST" && pathname === "/api/connect") {
        // Back-compat alias for the original dashboard connect form.
        assertLocalMutation(req);
        const body = await parseJsonBody(req, 64 * 1024);
        const provider = typeof body?.provider === "string" ? body.provider : "";
        if (!provider) throw new HttpError(400, "provider and key are required");
        const result = await saveKey(provider, body?.key);
        return sendJson(res, result.status, { status: "ok", ...result.body });
      }

      if (method === "POST" && pathname === "/api/keys/clear") {
        assertLocalMutation(req);
        const body = await parseJsonBody(req, 64 * 1024);
        if (body?.confirm !== "CLEAR") {
          throw new HttpError(400, 'Confirmation required: send {"confirm":"CLEAR"} to delete every stored key');
        }
        const cleared: string[] = [];
        const skippedEnv: string[] = [];
        for (const entry of catalogEntries(engine)) {
          const k = keyInfo(engine, entry);
          if (!k.requiresKey) continue;
          if (k.keySource === "stored") {
            setKeySafe(entry.name, "");
            healthCache.delete(entry.name);
            engine.healthTracker.reset(entry.name);
            cleared.push(entry.name);
          } else if (k.keySource === "environment") {
            skippedEnv.push(entry.name);
          }
        }
        logActivity("provider.keys_cleared", true,
          `Cleared ${cleared.length} stored key(s)${skippedEnv.length ? `; ${skippedEnv.length} environment key(s) untouched` : ""}`);
        return sendJson(res, 200, {
          ok: true, cleared, skippedEnv,
          message: cleared.length
            ? `Deleted stored keys for: ${cleared.join(", ")}.${skippedEnv.length ? ` Environment keys still active for: ${skippedEnv.join(", ")}.` : ""}`
            : `No stored keys to delete.${skippedEnv.length ? ` Environment keys still active for: ${skippedEnv.join(", ")}.` : ""}`,
        });
      }

      if (method === "GET" && pathname === "/api/models") {
        const views = catalogEntries(engine).map((e) => providerView(e));
        const live = url.searchParams.get("live") === "1";
        let liveByProvider: Record<string, string[]> | null = null;
        let liveError: string | null = null;
        if (live) {
          try {
            liveByProvider = await Promise.race([
              engine.listFreeModels(),
              new Promise<never>((_, reject) =>
                setTimeout(() => reject(new Error("Live model lookup timed out after 8s; showing catalog models")), 8000)),
            ]);
          } catch (err) {
            liveError = (err as Error).message;
          }
        }
        const byProvider: Record<string, { models: string[]; source: "live" | "catalog"; routable: boolean }> = {};
        const flat: { id: string; provider: string; routable: boolean; source: "live" | "catalog" }[] = [
          { id: "auto", provider: "aether", routable: true, source: "catalog" },
        ];
        for (const v of views) {
          const liveModels = liveByProvider?.[v.name];
          const models = liveModels && liveModels.length ? liveModels : v.models;
          const source = liveModels && liveModels.length ? "live" : "catalog";
          byProvider[v.name] = { models, source, routable: v.routable };
          for (const id of models) flat.push({ id, provider: v.name, routable: v.routable, source });
        }
        return sendJson(res, 200, {
          models: flat, byProvider, total: flat.length,
          live: Boolean(liveByProvider), liveError, checkedAt: Date.now(),
          note: liveByProvider
            ? "Routable providers were asked for their live model list; other providers show catalog models."
            : "Catalog models configured in Aether. Use live refresh to ask routable providers for their current list.",
        });
      }

      if (pathname === "/api/combos" && method === "GET") {
        const mgr = ComboManager.instance();
        return sendJson(res, 200, {
          combos: mgr.list(), active: effectiveActiveCombo(),
          strategies: ROUTING_STRATEGIES,
          note: "Selecting a combo rebuilds the gateway routing set from that combo's providers. Restore full catalog routing from the Combos page or POST /api/routing/reset.",
        });
      }
      if (pathname === "/api/combos" && method === "POST") {
        assertLocalMutation(req);
        const body = await parseJsonBody(req, 64 * 1024);
        const name = typeof body?.name === "string" ? body.name.trim() : "";
        if (!/^[A-Za-z0-9][A-Za-z0-9 _-]{0,63}$/.test(name)) {
          throw new HttpError(400, "Combo name must be 1-64 characters: letters, numbers, spaces, '-' or '_'");
        }
        const mgr = ComboManager.instance();
        if (mgr.get(name)) throw new HttpError(409, `A combo named "${name}" already exists`, "conflict");
        if (!Array.isArray(body?.providers) || body.providers.length === 0 || body.providers.length > 50) {
          throw new HttpError(400, "providers must be a non-empty array of provider names");
        }
        const providers: string[] = [];
        for (const p of body.providers) {
          if (typeof p !== "string") throw new HttpError(400, "providers must be provider name strings");
          const entry = findEntry(p);
          if (!entry) throw new HttpError(400, `Unknown provider: ${p}`);
          if (entry.type === "mock") throw new HttpError(400, "The mock provider cannot be part of a combo");
          if (!providers.includes(p)) providers.push(p);
        }
        let models: string[] = [];
        if (body.models !== undefined) {
          if (!Array.isArray(body.models) || body.models.length > 50 ||
              body.models.some((m: any) => typeof m !== "string" || !m.trim() || m.length > 200)) {
            throw new HttpError(400, "models must be an array of model name strings");
          }
          models = body.models.map((m: string) => m.trim());
        }
        if (!models.length) {
          models = providers
            .map((p) => findEntry(p)?.models[0])
            .filter((m): m is string => Boolean(m));
        }
        const description = typeof body?.description === "string" ? body.description.slice(0, 200) : undefined;
        if (body?.strategy !== undefined && !isRoutingStrategy(body.strategy)) {
          throw new HttpError(400, `strategy must be one of: ${ROUTING_STRATEGIES.map((s) => s.id).join(", ")}`);
        }
        const combo = mgr.create(name, { description, providers, models, strategy: body?.strategy });
        if (!combo) throw new HttpError(409, `Could not create combo "${name}"`, "conflict");
        logActivity("combo.created", true, `Combo "${name}" created (${combo.strategy}) with ${providers.length} provider(s)`);
        return sendJson(res, 201, { ok: true, combo, message: `Combo "${name}" created.` });
      }
      const comboMatch = pathname.match(/^\/api\/combos\/([^/]+)(\/select)?$/);
      if (comboMatch) {
        assertLocalMutation(req);
        const name = decodeURIComponent(comboMatch[1]);
        const mgr = ComboManager.instance();
        if (comboMatch[2] === "/select" && method === "POST") {
          const combo = mgr.select(name);
          if (!combo) throw new HttpError(404, `Combo not found: ${name}`, "not_found_error");
          const message = engine.applyCombo(combo);
          activeComboOverride = name;
          healthCache.clear();
          lastProbeAt = 0;
          logActivity("combo.selected", true, message);
          return sendJson(res, 200, {
            ok: true, combo, active: name, message,
            routingProviders: engine.configs_.map((c) => c.name),
            activeModel: engine.activeModel ?? null,
          });
        }
        if (!comboMatch[2] && method === "DELETE") {
          const combo = mgr.get(name);
          if (!combo) throw new HttpError(404, `Combo not found: ${name}`, "not_found_error");
          if (combo.default) throw new HttpError(403, `Built-in combo "${name}" cannot be deleted`, "forbidden");
          if (effectiveActiveCombo() === name) {
            throw new HttpError(409, `Combo "${name}" is currently active and gateway routing is limited to it. Select another combo (or restart the gateway) before deleting it.`, "conflict");
          }
          mgr.delete(name);
          logActivity("combo.deleted", true, `Combo "${name}" deleted`);
          return sendJson(res, 200, { ok: true, message: `Combo "${name}" deleted.`, active: effectiveActiveCombo() });
        }
        throw new HttpError(405, `Method not allowed: ${method} ${pathname}`, "method_not_allowed");
      }

      if (method === "POST" && pathname === "/api/routing/reset") {
        assertLocalMutation(req);
        engine.resetProviders();
        activeComboOverride = null;
        healthCache.clear();
        lastProbeAt = 0;
        logActivity("combo.reset", true, "Full catalog routing restored");
        return sendJson(res, 200, {
          ok: true, active: null,
          routingProviders: engine.configs_.map((c) => c.name),
          message: "Full catalog routing restored. No combo is limiting the gateway now.",
        });
      }

      if (method === "GET" && pathname === "/api/usage") {
        return sendJson(res, 200, usageView());
      }

      if (method === "GET" && pathname === "/api/activity") {
        const limitRaw = Number(url.searchParams.get("limit") ?? 100);
        const limit = Number.isFinite(limitRaw) ? Math.min(200, Math.max(1, Math.floor(limitRaw))) : 100;
        return sendJson(res, 200, {
          entries: [...activity].reverse().slice(0, limit),
          total: activity.length,
          note: "In-memory only; cleared when the gateway restarts. Prompts and key values are never logged.",
        });
      }
      if (method === "DELETE" && pathname === "/api/activity") {
        assertLocalMutation(req);
        activity.length = 0;
        logActivity("activity.cleared", true, "Activity log cleared");
        return sendJson(res, 200, { ok: true, message: "Activity log cleared." });
      }

      if (method === "GET" && pathname === "/api/settings") {
        const fileConfig = readFileConfig();
        const views = catalogEntries(engine).map((e) => providerView(e));
        return sendJson(res, 200, {
          paths: aetherPaths(),
          defaultModel: fileConfig.defaultModel,
          activeProvider: fileConfig.activeProvider,
          activeCombo: effectiveActiveCombo(),
          activeModel: engine.activeModel ?? null,
          mock: process.env.AETHER_MOCK === "1",
          version: VERSION,
          summary: summary(views),
          note: "defaultModel is the CLI default stored in config.json. Gateway routing itself picks providers by priority and health (model \"auto\").",
        });
      }
      if (method === "POST" && pathname === "/api/settings") {
        assertLocalMutation(req);
        const body = await parseJsonBody(req, 64 * 1024);
        const defaultModel = typeof body?.defaultModel === "string" ? body.defaultModel.trim() : "";
        if (!defaultModel || defaultModel.length > 200) {
          throw new HttpError(400, "defaultModel must be a non-empty string up to 200 characters");
        }
        const paths = aetherPaths();
        let existing: Record<string, unknown> = {};
        try {
          const parsed = JSON.parse(fs.readFileSync(paths.config, "utf8"));
          if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) existing = parsed;
        } catch { /* start from an empty config object */ }
        existing.defaultModel = defaultModel;
        fs.mkdirSync(paths.configDir, { recursive: true });
        const tmp = paths.config + ".tmp";
        fs.writeFileSync(tmp, JSON.stringify(existing, null, 2), "utf8");
        fs.renameSync(tmp, paths.config);
        logActivity("settings.updated", true, `CLI default model set to ${defaultModel}`, { model: defaultModel });
        return sendJson(res, 200, {
          ok: true, defaultModel,
          message: `CLI default model saved to ${paths.config}. Gateway routing still uses priority + health (model "auto").`,
        });
      }

      // --- Gateway chat API ------------------------------------------------
      if (method === "POST" && pathname === "/v1/messages") {
        // Anthropic Messages format (Claude Code) -> Aether router.
        const body = await parseJsonBody(req, 10 * 1024 * 1024);
        const system = typeof body?.system === "string" ? [{ role: "system", content: body.system }] : [];
        const msgs = Array.isArray(body?.messages) ? body.messages.map((m: any) => ({
          role: m.role,
          content: typeof m.content === "string" ? m.content : (m.content ?? []).filter((c: any) => c.type === "text").map((c: any) => c.text).join("\n"),
        })) : [];
        if (!msgs.length) return sendJson(res, 400, { error: { type: "invalid_request_error", message: "messages array is required" } });
        const started = Date.now();
        try {
          const result = await engine.chat([...system, ...msgs], [], { maxTokens: body?.max_tokens, ...routeOptsForModel(body?.model, req) });
          recordUsage(result.provider, result.model, result.usage);
          logActivity("chat.anthropic", true, `Anthropic-format chat answered by ${result.provider}`,
            { provider: result.provider, model: result.model, latencyMs: Date.now() - started });
          return sendJson(res, 200, {
            id: `msg_${Date.now()}`, type: "message", role: "assistant", model: result.model,
            content: [{ type: "text", text: result.text }],
            stop_reason: "end_turn",
            usage: { input_tokens: result.usage?.input_tokens ?? 0, output_tokens: result.usage?.output_tokens ?? 0 },
          });
        } catch (err) {
          logActivity("chat.anthropic", false, `Anthropic-format chat failed: ${(err as Error).message}`,
            { latencyMs: Date.now() - started });
          throw err;
        }
      }

      if (method === "GET" && pathname === "/health") {
        await probeHealth(url.searchParams.get("refresh") === "1");
        const views = catalogEntries(engine).map((e) => providerView(e));
        const s = summary(views);
        return sendJson(res, 200, {
          status: "ok",
          // providers/healthy keep their original meaning (routable set) and
          // now always agree with the summary counts below.
          providers: s.routable,
          healthy: s.healthy,
          unhealthy: s.unhealthy,
          unchecked: s.unchecked,
          catalogProviders: s.catalogProviders,
          keyConfigured: s.keyConfigured,
          routable: s.routable,
          uptimeMs: Date.now() - startedAt,
        });
      }

      if (method === "GET" && (pathname === "/v1/models" || pathname === "/models")) {
        const models = await engine.listFreeModels();
        return sendJson(res, 200, modelsToList(models));
      }

      if (method === "GET" && pathname === "/providers") {
        const statuses = await engine.healthAll();
        return sendJson(res, 200, statuses);
      }

      if (method === "POST" && pathname === "/reset-health") {
        assertLocalMutation(req);
        engine.resetHealth();
        healthCache.clear();
        lastProbeAt = 0;
        logActivity("health.reset", true, "Health state and circuit breakers reset");
        return sendJson(res, 200, { status: "ok", message: "Health state reset" });
      }

      if (method === "POST" && pathname === "/v1/chat/completions") {
        const body = await parseJsonBody(req, 10 * 1024 * 1024);
        const { model, messages, tools, stream, temperature, max_tokens } = body ?? {};
        if (!Array.isArray(messages)) {
          return sendJson(res, 400, { error: { message: "messages array is required", type: "invalid_request_error" } });
        }
        const chatOpts = {
          temperature: typeof temperature === "number" ? temperature : undefined,
          maxTokens: typeof max_tokens === "number" ? max_tokens : undefined,
          ...routeOptsForModel(model, req),
        };
        const started = Date.now();
        if (stream) {
          res.writeHead(200, {
            "Content-Type": "text/event-stream",
            "Cache-Control": "no-cache",
            Connection: "keep-alive",
          });
          const gen = engine.chatStream(messages, tools ?? [], chatOpts);
          const { usage, sawError } = await writeSSEStream(res, gen);
          // The streaming path does not report which provider answered, so
          // usage is logged as activity but not attributed in cost records.
          logActivity("chat.stream", !sawError,
            sawError ? "Streaming chat finished with provider errors" : "Streaming chat completed",
            { model: typeof model === "string" ? model : "auto", latencyMs: Date.now() - started });
          void usage;
          return;
        }
        const cacheKey = req.headers["x-aether-cache"] === "1"
          ? JSON.stringify({ model: model ?? "auto", messages, temperature }) : null;
        if (cacheKey) {
          const hit = responseCache.get(cacheKey);
          if (hit && Date.now() - hit.at < 60_000) {
            logActivity("chat.cache", true, "Served from opt-in response cache (60s TTL)", { model: typeof model === "string" ? model : "auto" });
            return sendJson(res, 200, { ...hit.body, _aether: { ...(hit.body._aether ?? {}), cached: true } });
          }
        }
        try {
          const result = await engine.chat(messages, tools ?? [], chatOpts);
          recordUsage(result.provider, result.model, result.usage);
          logActivity("chat.openai", true, `Chat answered by ${result.provider} (${result.attempts.length} attempt(s))`,
            { provider: result.provider, model: result.model, latencyMs: Date.now() - started });
          const chosenModel = model || result.model;
          const responseBody = {
            id: `chatcmpl-${Date.now()}`,
            object: "chat.completion",
            created: Math.floor(Date.now() / 1000),
            model: chosenModel,
            choices: [
              {
                index: 0,
                message: {
                  role: "assistant",
                  content: result.text,
                  ...(result.toolCalls.length
                    ? { tool_calls: result.toolCalls.map((tc: any) => ({
                        id: tc.id || `call_${Date.now()}`,
                        type: "function",
                        function: { name: tc.function.name, arguments: tc.function.arguments ?? "" },
                      })) }
                    : {}),
                },
                finish_reason: result.toolCalls.length ? "tool_calls" : "stop",
              },
            ],
            usage: result.usage ?? { prompt_tokens: 0, completion_tokens: 0, total_tokens: 0 },
            _aether: { attempts: result.attempts, provider: result.provider, strategy: (chatOpts as any).strategy ?? engine.activeStrategy, combo: (chatOpts as any).comboName ?? engine.activeCombo ?? null },
          };
          if (cacheKey) responseCache.set(cacheKey, { at: Date.now(), body: responseBody });
          return sendJson(res, 200, responseBody);
        } catch (err) {
          logActivity("chat.openai", false, `Chat failed: ${(err as Error).message}`,
            { model: typeof model === "string" ? model : "auto", latencyMs: Date.now() - started });
          throw err;
        }
      }

      if (method === "POST" && pathname === "/v1/chat") {
        const body = await parseJsonBody(req, 10 * 1024 * 1024);
        const { model, messages, tools, temperature, max_tokens } = body ?? {};
        if (!Array.isArray(messages)) {
          return sendJson(res, 400, { error: { message: "messages array is required", type: "invalid_request_error" } });
        }
        const started = Date.now();
        try {
          const result = await engine.chat(messages, tools ?? [], {
            temperature: typeof temperature === "number" ? temperature : undefined,
            maxTokens: typeof max_tokens === "number" ? max_tokens : undefined,
            ...routeOptsForModel(model, req),
          });
          recordUsage(result.provider, result.model, result.usage);
          logActivity("chat.native", true, `Chat answered by ${result.provider}`,
            { provider: result.provider, model: result.model, latencyMs: Date.now() - started });
          return sendJson(res, 200, {
            text: result.text,
            toolCalls: result.toolCalls,
            usage: result.usage,
            attempts: result.attempts,
            provider: result.provider,
            model: model || result.model,
          });
        } catch (err) {
          logActivity("chat.native", false, `Chat failed: ${(err as Error).message}`,
            { latencyMs: Date.now() - started });
          throw err;
        }
      }

      sendJson(res, 404, { error: { message: `Not found: ${method} ${pathname}`, type: "not_found_error" } });
    } catch (err) {
      if (err instanceof HttpError) {
        sendError(res, err.status, err.message, err.type);
      } else {
        sendError(res, 500, (err as Error).message, "internal_error");
      }
    }
  });

  return server;
}

function resolvePort(opts: ServerOptions): number {
  if (opts.port !== undefined) {
    if (!Number.isInteger(opts.port) || opts.port < 0 || opts.port > 65535) {
      throw new Error(`Invalid port option: ${opts.port}`);
    }
    return opts.port;
  }
  for (const name of ["PORT", "AETHER_PORT"] as const) {
    const raw = process.env[name];
    if (raw !== undefined && raw.trim() !== "") {
      const port = Number(raw);
      if (!Number.isInteger(port) || port < 0 || port > 65535) {
        throw new Error(`Invalid ${name} environment variable: "${raw}" (expected an integer 0-65535)`);
      }
      return port;
    }
  }
  return 31415;
}

export function startServer(opts: ServerOptions = {}): http.Server {
  const port = resolvePort(opts);
  const host = opts.host ?? (process.env.HOST?.trim() || "127.0.0.1");
  const engine = opts.engine ?? new RouterEngine();
  const server = createServer({ ...opts, engine });
  server.listen(port, host, () => {
    const address = server.address();
    const actualPort = typeof address === "object" && address ? address.port : port;
    const views = catalogEntries(engine).map((e) => ({
      enabled: e.enabled,
      keyConfigured: keyInfo(engine, e).keyConfigured,
      routable: isRoutable(engine, e),
    }));
    const enabled = views.filter((v) => v.enabled).length;
    const keyed = views.filter((v) => v.keyConfigured).length;
    const routable = views.filter((v) => v.routable).length;
    console.log(`Aether gateway running at http://localhost:${actualPort}`);
    console.log(`  Dashboard: http://localhost:${actualPort}/dashboard`);
    console.log(`Endpoints:`);
    console.log(`  GET  /health`);
    console.log(`  GET  /v1/models`);
    console.log(`  POST /v1/chat/completions`);
    console.log(`  POST /v1/messages`);
    console.log(`  POST /v1/chat`);
    console.log(`  GET  /api/status  /api/providers  /api/models  /api/combos  /api/usage  /api/activity`);
    console.log(`Providers: ${views.length} in catalog, ${enabled} enabled, ${keyed} with a key configured, ${routable} routable now`);
    if (host !== "127.0.0.1" && host !== "localhost" && host !== "::1") {
      console.log(`WARNING: bound to ${host}. Anyone who can reach port ${actualPort} can manage provider keys from the dashboard. Set HOST=127.0.0.1 to keep it local-only.`);
    }
  });
  return server;
}

if (process.argv[1] && path.resolve(fileURLToPath(import.meta.url)) === path.resolve(process.argv[1])) {
  try {
    const server = startServer();
    server.on("error", (err: NodeJS.ErrnoException) => {
      console.error("Failed to start server:", err);
      process.exit(1);
    });
  } catch (err) {
    console.error("Failed to start server:", err);
    process.exit(1);
  }
}
