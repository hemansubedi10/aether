// Prompt pipeline: turn a short user prompt into a well-specified instruction,
// transparently. Everything here is a pure function of (prompt, cwd, env) so
// the TUI, the one-shot CLI, the dashboard/server, or the agent can all wire
// it in without depending on each other.
//
// Honesty rules:
//  - Context lines only state facts actually gathered (git branch/status,
//    files that exist, @mentions that resolved). Nothing is invented.
//  - The enhanced instruction keeps the user's words verbatim as the Goal.
//  - The panel shown to the user says exactly what was added and how to
//    turn it off (AETHER_NO_PIPELINE=1 or --raw).

import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { execFileSync } from "node:child_process";

export type Intent = "code" | "fix" | "refactor" | "explain" | "question" | "chat";

export interface Mention {
  /** Path as written after the @, e.g. "src/index.ts". */
  rel: string;
  /** True when the file exists inside cwd and was inlined. */
  resolved: boolean;
  /** Bytes inlined (0 when unresolved). */
  bytes: number;
}

export interface RepoContext {
  cwd: string;
  /** Display form of cwd (~ for home). */
  cwdDisplay: string;
  isGitRepo: boolean;
  gitBranch?: string;
  /** Number of changed/untracked entries in `git status --porcelain`. */
  gitDirtyCount?: number;
  /** Instruction/readme files that actually exist in cwd, e.g. ["AETHER.md"]. */
  projectFiles: string[];
  mentions: Mention[];
}

export interface PipelinePlan {
  intent: Intent;
  /** The prompt exactly as the user typed it. */
  original: string;
  /** What is actually sent to the model. */
  enhanced: string;
  context: RepoContext;
  /** Short human plan steps shown in the panel. */
  steps: string[];
  /** True when enhancement was skipped (chat / disabled) and enhanced === original-ish. */
  passthrough: boolean;
}

export interface PipelineOptions {
  cwd?: string;
  /** Force-disable enhancement (the --raw flag). */
  raw?: boolean;
  env?: NodeJS.ProcessEnv;
}

const PROJECT_FILES = ["AETHER.md", "AGENTS.md", "README.md", "package.json", "pyproject.toml", "Cargo.toml", "go.mod"];

/** Pipeline is on unless AETHER_NO_PIPELINE=1/true or --raw was passed. */
export function pipelineEnabled(opts: PipelineOptions = {}): boolean {
  if (opts.raw) return false;
  const v = (opts.env ?? process.env).AETHER_NO_PIPELINE;
  return !(v === "1" || v?.toLowerCase() === "true");
}

// ---------------------------------------------------------------------------
// Intent classification (rule-based, ordered most-specific first)
// ---------------------------------------------------------------------------

const FIX_RE = /\b(fix|bug|broken|crash(?:es|ing|ed)?|error|exception|failing|fails?|debug|not working|doesn'?t work|stack ?trace|regression)\b/i;
const REFACTOR_RE = /\b(refactor|clean ?up|rename|extract|split (?:up|out)|reorganize|reorganise|simplify|deduplicate|modernize|modernise)\b/i;
const EXPLAIN_RE = /\b(explain|how does|how do|walk me through|what does .{0,60} do|describe how|teach me)\b/i;
const CODE_RE = /\b(write|create|build|implement|add|make|generate|scaffold|set ?up|develop|code|program|script|function|component|endpoint|api|cli|app|feature|test|migrate|convert|port|integrate|wire up)\b/i;
const QUESTION_RE = /^(what|why|when|where|which|who|how|is|are|can|should|does|do)\b/i;
const CHAT_RE = /^(hi|hello|hey|yo|thanks|thank you|ok|okay|cool|nice|great|bye|good (morning|evening|afternoon|night))\b[\s!.]*$/i;

export function classifyIntent(prompt: string): Intent {
  const text = prompt.trim();
  if (!text) return "chat";
  if (CHAT_RE.test(text)) return "chat";
  if (FIX_RE.test(text)) return "fix";
  if (REFACTOR_RE.test(text)) return "refactor";
  if (EXPLAIN_RE.test(text)) return "explain";
  if (CODE_RE.test(text)) return "code";
  if (text.endsWith("?") || QUESTION_RE.test(text)) return "question";
  return "chat";
}

// ---------------------------------------------------------------------------
// @file mentions
// ---------------------------------------------------------------------------

const MENTION_RE = /@([\w./-]+)/g;
const MAX_MENTION_BYTES = 8000;

/** Mentions in the prompt, with whether each resolves to a real file in cwd. */
export function findMentions(text: string, cwd: string = process.cwd()): Mention[] {
  const out: Mention[] = [];
  const seen = new Set<string>();
  for (const m of text.matchAll(MENTION_RE)) {
    const rel = m[1];
    if (seen.has(rel)) continue;
    seen.add(rel);
    let resolved = false;
    let bytes = 0;
    try {
      const target = path.resolve(cwd, rel);
      const inside = path.relative(cwd, target);
      if (inside && !inside.startsWith("..") && !path.isAbsolute(inside) && fs.statSync(target).isFile()) {
        resolved = true;
        bytes = Math.min(fs.statSync(target).size, MAX_MENTION_BYTES);
      }
    } catch {
      resolved = false;
    }
    out.push({ rel, resolved, bytes });
  }
  return out;
}

/**
 * Inline @file mentions as <file> blocks (capped, cwd-contained).
 * Unresolved mentions are left untouched so the model/user can see them.
 */
export function expandMentions(text: string, cwd: string = process.cwd()): string {
  return text.replace(MENTION_RE, (whole, rel: string) => {
    try {
      const target = path.resolve(cwd, rel);
      const inside = path.relative(cwd, target);
      if (!inside || inside.startsWith("..") || path.isAbsolute(inside)) return whole;
      if (!fs.statSync(target).isFile()) return whole;
      const content = fs.readFileSync(target, "utf8").slice(0, MAX_MENTION_BYTES);
      return `${whole}\n<file path="${rel}">\n${content}\n</file>`;
    } catch {
      return whole;
    }
  });
}

// ---------------------------------------------------------------------------
// Repo context (facts only)
// ---------------------------------------------------------------------------

function git(args: string[], cwd: string): string | undefined {
  try {
    return execFileSync("git", args, { cwd, encoding: "utf8", timeout: 1500, stdio: ["ignore", "pipe", "ignore"] }).trim();
  } catch {
    return undefined;
  }
}

export function gatherRepoContext(prompt: string, cwd: string = process.cwd()): RepoContext {
  const home = os.homedir();
  const cwdDisplay = cwd === home ? "~" : cwd.startsWith(home + path.sep) ? "~" + cwd.slice(home.length) : cwd;
  const projectFiles = PROJECT_FILES.filter((f) => {
    try {
      return fs.statSync(path.join(cwd, f)).isFile();
    } catch {
      return false;
    }
  });
  const branch = git(["rev-parse", "--abbrev-ref", "HEAD"], cwd);
  let gitDirtyCount: number | undefined;
  if (branch !== undefined) {
    const status = git(["status", "--porcelain"], cwd);
    gitDirtyCount = status ? status.split("\n").filter(Boolean).length : 0;
  }
  return {
    cwd,
    cwdDisplay,
    isGitRepo: branch !== undefined,
    gitBranch: branch === "HEAD" ? "(detached HEAD)" : branch,
    gitDirtyCount,
    projectFiles,
    mentions: findMentions(prompt, cwd),
  };
}

// ---------------------------------------------------------------------------
// Enhancement
// ---------------------------------------------------------------------------

const PLAN_STEPS: Record<Intent, string[]> = {
  code: ["inspect relevant files first", "implement the smallest complete change", "run build/tests to verify", "summarize what changed"],
  fix: ["reproduce / locate the failure", "find the root cause before editing", "apply the minimal fix", "re-run the failing check to verify"],
  refactor: ["map current behavior and callers", "refactor without changing behavior", "run build/tests to verify nothing broke", "summarize the new structure"],
  explain: ["inspect the actual code/docs before answering", "explain step by step with a concrete example", "cite the files/functions involved"],
  question: ["answer directly first", "support with specifics, flag uncertainty honestly"],
  chat: ["reply naturally and briefly"],
};

const OUTPUT_FORMAT: Record<Intent, string> = {
  code: "Working code via tools, then a 1-3 sentence summary of files changed and how it was verified.",
  fix: "Root cause in one line, the fix, and the verification result (exact command output if it failed).",
  refactor: "What moved/changed and why, confirmation behavior is unchanged, verification result.",
  explain: "Plain words first, then detail; short example; file/function references.",
  question: "Direct answer first, then supporting detail. Say so if unsure.",
  chat: "Brief, natural reply.",
};

function contextLines(ctx: RepoContext): string[] {
  const lines: string[] = [`- Working directory: ${ctx.cwdDisplay}`];
  if (ctx.isGitRepo) {
    lines.push(`- Git: branch ${ctx.gitBranch}, ${ctx.gitDirtyCount ?? 0} changed/untracked file(s)`);
  }
  if (ctx.projectFiles.length) lines.push(`- Project files present: ${ctx.projectFiles.join(", ")} (open AETHER.md/AGENTS.md first if listed)`);
  const resolved = ctx.mentions.filter((m) => m.resolved);
  const unresolved = ctx.mentions.filter((m) => !m.resolved);
  if (resolved.length) lines.push(`- Files attached by the user: ${resolved.map((m) => `@${m.rel}`).join(", ")}`);
  if (unresolved.length) lines.push(`- Mentioned but NOT found on disk (do not invent their contents): ${unresolved.map((m) => `@${m.rel}`).join(", ")}`);
  return lines;
}

/**
 * Build the pipeline plan for a prompt. When disabled (or the prompt is a
 * plain greeting), `enhanced` is just the mention-expanded original.
 */
export function buildPipeline(prompt: string, opts: PipelineOptions = {}): PipelinePlan {
  const cwd = opts.cwd ?? process.cwd();
  const original = prompt.trim();
  const intent = classifyIntent(original);
  const context = gatherRepoContext(original, cwd);
  const expanded = expandMentions(original, cwd);
  const steps = PLAN_STEPS[intent];

  if (!pipelineEnabled(opts) || intent === "chat") {
    return { intent, original, enhanced: expanded, context, steps, passthrough: true };
  }

  const enhanced = [
    `Goal: ${expanded}`,
    "",
    "Context (gathered automatically, facts only):",
    ...contextLines(context),
    "",
    "Constraints:",
    "- Inspect files before editing them; never invent file contents, APIs, or test results.",
    "- Smallest targeted change that fully solves the goal; match existing style.",
    "- If a tool fails, use the error message and retry with a fix; report failures honestly.",
    "",
    `Plan: ${steps.map((s, i) => `${i + 1}. ${s}`).join("  ")}`,
    `Output: ${OUTPUT_FORMAT[intent]}`,
    "Verify: run the project's build/tests (or the narrowest relevant check) before claiming done; if you cannot verify, say exactly what is unverified.",
  ].join("\n");

  return { intent, original, enhanced, context, steps, passthrough: false };
}

// ---------------------------------------------------------------------------
// Display
// ---------------------------------------------------------------------------

const ESC = "\u001b";
const paint = (on: boolean, code: string, s: string) => (on ? `${ESC}[${code}m${s}${ESC}[0m` : s);

export function contextSummary(ctx: RepoContext): string {
  const parts: string[] = [];
  if (ctx.isGitRepo) parts.push(`git ${ctx.gitBranch}${ctx.gitDirtyCount ? ` (${ctx.gitDirtyCount} dirty)` : " (clean)"}`);
  if (ctx.projectFiles.length) parts.push(ctx.projectFiles.slice(0, 3).join(", "));
  const resolved = ctx.mentions.filter((m) => m.resolved);
  if (resolved.length) parts.push(resolved.map((m) => `@${m.rel}`).join(" "));
  const unresolved = ctx.mentions.filter((m) => !m.resolved);
  if (unresolved.length) parts.push(`missing: ${unresolved.map((m) => `@${m.rel}`).join(" ")}`);
  return parts.length ? parts.join(" · ") : ctx.cwdDisplay;
}

/** Compact 3-line panel shown before the model runs. Plain when color=false. */
export function formatPipelinePanel(plan: PipelinePlan, opts: { color?: boolean; width?: number } = {}): string {
  const color = opts.color ?? false;
  const width = Math.max(40, Math.min(opts.width ?? 100, 120));
  const rule = (color ? "─" : "-").repeat(Math.min(width, 72));
  const head = paint(color, "36;1", "◆ pipeline") + paint(color, "2", `  intent: ${plan.intent} · context: ${contextSummary(plan.context)}`);
  const planLine = paint(color, "2", `  plan: ${plan.steps.join(" → ")}`);
  const foot = plan.passthrough
    ? paint(color, "2", "  sent as-is (chat or pipeline off; AETHER_NO_PIPELINE=1 / --raw disables enhancement)")
    : paint(color, "2", "  enhanced instruction sent (goal + context + constraints + verify) · disable: AETHER_NO_PIPELINE=1 or --raw");
  return [rule, head, planLine, foot].join("\n");
}

// ---------------------------------------------------------------------------
// Tool-call display + friendly errors (shared by TUI and one-shot CLI)
// ---------------------------------------------------------------------------

const SECRET_KEY_RE = /(key|token|secret|password|auth|credential)/i;

/** One-line summary of a tool call: name + the args that matter, secrets/content collapsed. */
export function summarizeToolCall(name: string, rawArgs: unknown): string {
  let args: Record<string, unknown> = {};
  if (rawArgs && typeof rawArgs === "object" && !Array.isArray(rawArgs)) args = rawArgs as Record<string, unknown>;
  else if (typeof rawArgs === "string" && rawArgs.trim()) {
    try {
      const parsed = JSON.parse(rawArgs);
      if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) args = parsed;
    } catch {
      return `${name} ${truncate(rawArgs.replace(/\s+/g, " "), 60)}`;
    }
  }
  const preferred = ["path", "file", "command", "cmd", "query", "pattern", "url", "name", "dir", "directory"];
  const parts: string[] = [];
  for (const key of preferred) {
    if (key in args) parts.push(`${key}=${truncate(String(args[key]), 56)}`);
  }
  for (const [key, value] of Object.entries(args)) {
    if (preferred.includes(key)) continue;
    if (SECRET_KEY_RE.test(key)) parts.push(`${key}=•••`);
    else if (typeof value === "string" && value.length > 60) parts.push(`${key}: ${value.length} chars`);
    else if (typeof value === "string" || typeof value === "number" || typeof value === "boolean") parts.push(`${key}=${truncate(String(value), 40)}`);
    if (parts.length >= 4) break;
  }
  return parts.length ? `${name}  ${parts.join("  ")}` : name;
}

/** Collapse a tool result to a one-line preview. */
export function summarizeToolResult(result: unknown, max = 100): string {
  const text = typeof result === "string" ? result : JSON.stringify(result ?? "");
  const lines = text.split("\n").filter((l) => l.trim().length > 0);
  if (!lines.length) return "(no output)";
  const first = truncate(lines[0].trim(), max);
  return lines.length > 1 ? `${first}  … (+${lines.length - 1} lines)` : first;
}

export function truncate(s: string, max: number): string {
  return s.length <= max ? s : s.slice(0, Math.max(0, max - 1)) + "…";
}

/** Turn a raw error into "what happened + next step". Never invents a cause. */
export function friendlyError(err: unknown): string {
  const msg = err instanceof Error ? err.message : String(err);
  const lower = msg.toLowerCase();
  let hint: string | undefined;
  if (/all \d+ providers failed|no model answered|no providers/.test(lower)) {
    hint = "Next: start Ollama (`ollama serve`, then `ollama pull qwen2.5-coder:7b`), connect a free key (`/connect openrouter-free <key>`), or test offline with AETHER_MOCK=1. Run /doctor for details.";
  } else if (/econnrefused|fetch failed|network|enotfound|etimedout|timed out|timeout/.test(lower)) {
    hint = "Next: check the provider is reachable (Ollama running? internet up?), then /providers or /doctor.";
  } else if (/401|403|unauthorized|invalid api key|api key/.test(lower)) {
    hint = "Next: check the key with /keys and reconnect with /connect <provider> <key>.";
  } else if (/429|rate limit|quota/.test(lower)) {
    hint = "Next: wait a moment or switch provider with /provider <name> (see /providers).";
  } else if (/enoent|no such file/.test(lower)) {
    hint = "Next: check the path exists relative to the current directory.";
  }
  return hint ? `${msg}\n${hint}` : msg;
}
