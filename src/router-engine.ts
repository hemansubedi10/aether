import { HealthTracker } from "./health.js";
import { createProvider, type Provider, type ProviderConfig } from "./providers/index.js";
import { PROVIDER_REGISTRY, type FreeProvider } from "./providers/registry.js";
import { KeyManager, ENV_MAP } from "./keys.js";
import { type Combo } from "./combos.js";

export interface RouteAttempt {
  provider: string;
  model: string;
  ok: boolean;
  error?: string;
  latencyMs: number;
}

export interface RouteResult {
  text: string;
  toolCalls: any[];
  usage?: { input_tokens: number; output_tokens: number };
  attempts: RouteAttempt[];
  provider: string;
  model: string;
}

export class RouterEngine {
  private health: HealthTracker;
  private cache = new Map<string, Provider>();
  private configs: ProviderConfig[];
  private keyManager: KeyManager;
  activeModel?: string;

  constructor(providers?: FreeProvider[], health?: HealthTracker, keyManager?: KeyManager) {
    this.health = health ?? new HealthTracker();
    this.keyManager = keyManager ?? KeyManager.instance();
    const mock = process.env.AETHER_MOCK === "1"
      ? [{ name: "aether-mock", type: "mock" as const, baseURL: "", models: ["aether-mock-1"], priority: 0, enabled: true, maxRetries: 0, timeoutMs: 5000 }]
      : [];
    this.configs = [...mock, ...(providers ?? PROVIDER_REGISTRY)].map((p) => ({
      name: p.name,
      type: p.type,
      baseURL: p.baseURL,
      apiKey: this.keyManager.get(p.name) ?? process.env[ENV_MAP[p.name] ?? ""],
      models: p.models,
      priority: p.priority,
      enabled: p.enabled,
      maxRetries: p.maxRetries,
      timeoutMs: p.timeoutMs,
    }));
  }

  get configs_(): ProviderConfig[] { return this.configs; }
  get healthTracker(): HealthTracker { return this.health; }
  get keys(): KeyManager { return this.keyManager; }

  /** Update the key for a provider and invalidate the cached provider so the
   *  new credential takes effect on the next request. */
  setKey(name: string, key: string): void {
    this.keyManager.set(name, key);
    const cfg = this.configs.find((c) => c.name === name);
    if (cfg) cfg.apiKey = key.trim() || undefined;
    this.cache.delete(name);
  }

  /** Activate a combo: rebuild the router's active provider list from the
   *  combo's providers (in order), set the active model to the combo's first
   *  model, and invalidate the provider cache so the new providers load. */
  applyCombo(combo: Combo): string {
    this.configs = (combo.providers ?? [])
      .map((name) => {
        const p = PROVIDER_REGISTRY.find((x: FreeProvider) => x.name === name);
        if (!p) return undefined;
        return {
          name: p.name,
          type: p.type,
          baseURL: p.baseURL,
          apiKey: this.keyManager.get(p.name) ?? process.env[ENV_MAP[p.name] ?? ""],
          models: p.models,
          priority: p.priority,
          enabled: p.enabled,
          maxRetries: p.maxRetries,
          timeoutMs: p.timeoutMs,
        } as ProviderConfig;
      })
      .filter((c): c is ProviderConfig => Boolean(c));
    this.cache.clear();
    this.activeModel = combo.models?.[0];
    const provs = this.configs.map((c) => c.name).join(", ") || "(none)";
    return `Combo "${combo.name}" active: ${this.configs.length} provider(s) [${provs}], model: ${this.activeModel ?? "(none)"}`;
  }

  private async getProvider(cfg: ProviderConfig): Promise<Provider> {
    const cached = this.cache.get(cfg.name);
    if (cached) return cached;
    const p = await createProvider(cfg);
    this.cache.set(cfg.name, p);
    return p;
  }

  private sorted(): ProviderConfig[] {
    // Only try providers that can actually answer: local Ollama, the mock,
    // or a cloud provider the user connected a key for. Trying 15 keyless
    // cloud APIs made first run hang for minutes.
    return [...this.configs]
      .filter((p) => p.enabled)
      .filter((p) => p.type === "ollama" || p.type === "mock" || Boolean(p.apiKey))
      .sort((a, b) => a.priority - b.priority);
  }

  private setupHint(): string {
    return "No model answered. Quick start: (1) install Ollama and run: ollama pull qwen2.5-coder:7b, or (2) connect a free key: /connect openrouter-free <key> (or set OPENROUTER_API_KEY / GROQ_API_KEY), or (3) test offline: AETHER_MOCK=1 aether \"hello\".";
  }

  async *chatStream(
    messages: any[],
    tools: any[],
    opts?: { temperature?: number; maxTokens?: number; signal?: AbortSignal; excludeProviders?: string[] }
  ): AsyncGenerator<any> {
    const order = this.sorted().filter((p) => !opts?.excludeProviders?.includes(p.name));
    if (order.length === 0) {
      yield { type: "error", error: "No providers configured" };
      return;
    }
    let lastError = "";
    for (const cfg of order) {
      if (!this.health.isAvailable(cfg.name)) continue;
      const provider = await this.getProvider(cfg);
      const model = cfg.models[0] ?? "";
      const start = Date.now();
      try {
        let usage: any;
        for await (const chunk of provider.chat(messages, tools, {
          signal: opts?.signal,
          temperature: opts?.temperature,
          maxTokens: opts?.maxTokens,
        })) {
          if (chunk.type === "done") usage = chunk.usage;
          if (chunk.type === "error" && chunk.error) throw new Error(chunk.error);
          yield chunk;
        }
        this.health.recordSuccess(cfg.name);
        if (!usage) yield { type: "done", usage };
        return;
      } catch (err) {
        const msg = (err as Error).message;
        lastError = msg;
        this.health.recordFailure(cfg.name, msg);
        if (opts?.signal?.aborted) {
          yield { type: "error", error: `Aborted: ${msg}` };
          return;
        }
        yield {
          type: "error",
          error: `Provider ${cfg.name} failed (${msg}); failing over...`,
        };
      }
    }
    yield {
      type: "error",
      error: `All ${order.length} providers failed. Last: ${lastError || "unknown"}. ${this.setupHint()}`,
    };
  }

  async chat(messages: any[], tools: any[], opts?: { temperature?: number; maxTokens?: number; signal?: AbortSignal; excludeProviders?: string[] }): Promise<RouteResult> {
    const order = this.sorted().filter((p) => !opts?.excludeProviders?.includes(p.name));
    const attempts: RouteAttempt[] = [];
    let lastError = "";
    for (const cfg of order) {
      if (!this.health.isAvailable(cfg.name)) continue;
      const provider = await this.getProvider(cfg);
      const model = cfg.models[0] ?? "";
      const start = Date.now();
      try {
        let text = "", toolCalls: any[] = [], usage: any;
        for await (const chunk of provider.chat(messages, tools, { signal: opts?.signal, temperature: opts?.temperature, maxTokens: opts?.maxTokens })) {
          if (chunk.type === "text" && chunk.text) text += chunk.text;
          if (chunk.type === "tool_call" && chunk.tool_call) toolCalls.push(chunk.tool_call);
          if (chunk.type === "done") usage = chunk.usage;
          if (chunk.type === "error" && chunk.error) throw new Error(chunk.error);
        }
        this.health.recordSuccess(cfg.name);
        attempts.push({ provider: cfg.name, model, ok: true, latencyMs: Date.now() - start });
        return { text, toolCalls, usage, attempts, provider: cfg.name, model };
      } catch (err) {
        const msg = (err as Error).message;
        lastError = msg;
        this.health.recordFailure(cfg.name, msg);
        attempts.push({ provider: cfg.name, model, ok: false, error: msg, latencyMs: Date.now() - start });
        if (opts?.signal?.aborted) break;
      }
    }
    throw new Error(`All ${order.length} providers failed. Last: ${lastError}. ${this.setupHint()}`);
  }

  async listFreeModels(): Promise<Record<string, string[]>> {
    const entries = await Promise.all(this.sorted().map(async (cfg) => {
      try {
        const p = await this.getProvider(cfg);
        const models = await p.listModels();
        return [cfg.name, models.length ? models : cfg.models] as const;
      } catch { return [cfg.name, cfg.models] as const; }
    }));
    return Object.fromEntries(entries);
  }

  async healthAll() {
    // Parallel, and only providers that can answer (local/mock/keyed).
    // Sequential checks over 17 providers made /providers hang ~a minute.
    return Promise.all(this.sorted().map(async (cfg) => {
      try {
        const provider = await this.getProvider(cfg);
        const status = await provider.health();
        return { provider: cfg.name, ...status };
      } catch {
        return { provider: cfg.name, healthy: false, failures: 0, lastCheck: 0, circuitOpen: false, cooldownUntil: 0 };
      }
    }));
  }

  resetHealth() { this.health.resetAll(); }
}