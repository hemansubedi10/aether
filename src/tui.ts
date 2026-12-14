import * as readline from "node:readline";
import { execSync } from "node:child_process";
import * as os from "node:os";
import type { ChatChunk, Message } from "./types.js";
import { Agent } from "./agent.js";
import { Session } from "./session.js";
import { Router } from "./router.js";
import { Arena, type ArenaResult } from "./arena.js";
import { CommandHandler, parseCommand, suggestCommand, type CommandContext } from "./commands.js";
import { getConfig } from "./config.js";
import { messageText } from "./types.js";
import { HealthTracker } from "./health.js";
import { ToolRegistry } from "./tools/registry.js";
import type { CostTracker } from "./cost.js";
import type { Settings } from "./settings.js";
import type { Skills } from "./skills.js";
import type { Checkpoint } from "./checkpoint.js";
import {
  buildPipeline,
  expandMentions,
  formatPipelinePanel,
  friendlyError,
  pipelineEnabled,
  summarizeToolCall,
  summarizeToolResult,
  truncate,
} from "./pipeline.js";
import {
  makeReadFileTool,
  makeWriteFileTool,
  makeEditFileTool,
  makeListDirTool,
  makeBashTool,
} from "./tools/filesystem.js";

const ESC = "\u001b";
const CURSOR_HIDE = `${ESC}[?25l`;
const CURSOR_SHOW = `${ESC}[?25h`;
const ALT_SCREEN = `${ESC}[?1049h`;
const ALT_SCREEN_OFF = `${ESC}[?1049l`;
const BRACKETED_PASTE_ON = `${ESC}[?2004h`;
const BRACKETED_PASTE_OFF = `${ESC}[?2004l`;
const CLEAR = `${ESC}[2J${ESC}[H`;
const ANSI_RE = /\u001b\[[0-9;?]*[A-Za-z]/g;
const SPINNER = ["⠋", "⠙", "⠹", "⠸", "⠼", "⠴", "⠦", "⠧", "⠇", "⠏"];

/** Color only on a real TTY, honoring NO_COLOR and TERM=dumb. */
export function stdoutColor(): boolean {
  return Boolean(process.stdout.isTTY) && !process.env.NO_COLOR && process.env.TERM !== "dumb";
}

type MsgRole = "user" | "assistant" | "system" | "tool" | "welcome" | "pipeline";
interface Msg {
  role: MsgRole;
  content: string;
}

export interface TUIOptions {
  agent: Agent;
  router: Router;
  session: Session;
  arena: Arena;
  costTracker?: CostTracker;
  skills?: Skills;
  checkpoint?: Checkpoint;
  settings?: Settings;
  version?: string;
  /** Start with the prompt pipeline off (same as --raw). */
  raw?: boolean;
}

export class TUI {
  readonly agent: Agent;
  readonly router: Router;
  readonly session: Session;
  readonly arena: Arena;
  readonly costTracker?: CostTracker;
  readonly skills?: Skills;
  readonly checkpoint?: Checkpoint;
  readonly settings?: Settings;
  readonly version?: string;

  private rl: readline.Interface;
  private isTty: boolean;
  private color: boolean;
  private interactive = false;
  private running = true;
  private messages: Msg[] = [];
  private input = "";
  private cursor = 0;
  private scrollUpLines = 0;
  private spinnerIdx = 0;
  private spinnerTimer: NodeJS.Timeout | null = null;
  private thinking = false;
  private thinkingSince = 0;
  private activity = "thinking";
  private arenaMode = false;
  private resizeTimer: NodeJS.Timeout | null = null;
  private renderTimer: NodeJS.Timeout | null = null;
  private paletteIndex = 0;
  private history: string[] = [];
  private historyIndex = -1;
  private historyDraft = "";
  private escBuffer = "";
  private ctrlCArmed = false;
  private pipelineOverride: boolean | undefined;
  private streamedChars = 0;
  private toolStartedAt = 0;
  private updateNotice: string | null = null;
  private lineQueue: Promise<void> = Promise.resolve();

  constructor(opts: TUIOptions) {
    this.agent = opts.agent;
    this.router = opts.router;
    this.session = opts.session;
    this.arena = opts.arena;
    this.costTracker = opts.costTracker;
    this.skills = opts.skills;
    this.checkpoint = opts.checkpoint;
    this.settings = opts.settings;
    this.version = opts.version;
    if (opts.raw) this.pipelineOverride = false;

    this.isTty = Boolean(process.stdin.isTTY && process.stdout.isTTY);
    this.color = this.isTty && stdoutColor();
    this.rl = readline.createInterface({
      input: process.stdin,
      output: process.stdout,
      terminal: false,
      crlfDelay: Infinity,
    });
    for (const m of this.session.messages) {
      if (m.role === "system") continue;
      this.messages.push({ role: m.role as MsgRole, content: messageText(m) });
    }
  }

  // -- small paint helpers (all no-ops when color is off) -------------------
  private paint(code: string, s: string): string {
    return this.color ? `${ESC}[${code}m${s}${ESC}[0m` : s;
  }
  private bold = (s: string) => this.paint("1", s);
  private dim = (s: string) => this.paint("2", s);
  private cyan = (s: string) => this.paint("36", s);
  private green = (s: string) => this.paint("32", s);
  private yellow = (s: string) => this.paint("33", s);
  private red = (s: string) => this.paint("31", s);
  private gray = (s: string) => this.paint("90", s);

  pipelineOn(): boolean {
    return this.pipelineOverride ?? pipelineEnabled();
  }
  setPipeline(on: boolean): void {
    this.pipelineOverride = on;
  }

  /** Update popup rendered inside the TUI so it never corrupts the alt-screen. */
  showUpdatePopup(text: string): void {
    this.updateNotice = text;
    if (this.interactive && this.isTty) {
      this.messages.push({ role: "system", content: text });
      this.render();
    } else {
      process.stderr.write(text.replace(ANSI_RE, "") + "\n");
    }
  }

  showSystem(text: string): void {
    if (this.interactive && this.isTty) {
      this.messages.push({ role: "system", content: text });
      this.render();
    } else {
      // One-shot command or piped mode: plain stdout, never ANSI/screen clears.
      process.stdout.write(text.replace(ANSI_RE, "") + "\n");
    }
  }

  clearMessages(): void {
    this.messages = [];
    this.scrollUpLines = 0;
    if (this.interactive) this.render();
  }

  exit(code = 0): void {
    this.running = false;
    this.cleanup();
    process.exit(code);
  }

  enterArena(): void {
    this.arenaMode = true;
    this.showSystem("Arena mode: type a prompt to compare models side-by-side. /arena exit to return to chat.");
  }

  exitArena(): void {
    this.arenaMode = false;
    this.showSystem("Returned to chat mode.");
  }

  start(): void {
    if (!this.isTty) {
      this.runNonTty();
      return;
    }
    this.interactive = true;
    if (this.messages.length === 0) this.messages.push({ role: "welcome", content: this.welcomeText() });
    process.stdin.setEncoding("utf8");
    if (typeof process.stdin.setRawMode === "function") process.stdin.setRawMode(true);
    process.stdin.resume();
    process.stdout.write(ALT_SCREEN + CURSOR_HIDE + BRACKETED_PASTE_ON);
    process.stdout.on("resize", () => this.scheduleResize());
    process.stdin.on("data", (data: Buffer | string) => this.handleRawInput(data.toString()));
    this.render();
  }

  private welcomeText(): string {
    const provider = this.router.getActiveProvider() ?? "auto";
    const model = this.router.getActiveModel() ?? "default model";
    const mode = this.agent.getMode?.() ?? "normal";
    return [
      `✦ aether${this.version ? ` v${this.version}` : ""} — free multi-provider coding CLI`,
      `${provider} · ${model} · mode ${mode} · pipeline ${this.pipelineOn() ? "on" : "off"}`,
      this.cwdDisplay(),
      "Type a prompt — the pipeline adds intent, repo context and a plan, shown before it runs.",
      "/help commands · ? shortcuts · Shift+Tab mode · @file attach · !shell · Tab complete · ↑ history · Ctrl+D exit",
    ].join("\n");
  }

  private cwdDisplay(): string {
    const cwd = process.cwd();
    const home = os.homedir();
    return cwd === home ? "~" : cwd.startsWith(home + "/") ? "~" + cwd.slice(home.length) : cwd;
  }

  private scheduleResize(): void {
    if (this.resizeTimer) clearTimeout(this.resizeTimer);
    this.resizeTimer = setTimeout(() => this.render(), 80);
  }

  private cleanup(): void {
    if (this.spinnerTimer) clearInterval(this.spinnerTimer);
    if (this.resizeTimer) clearTimeout(this.resizeTimer);
    if (this.renderTimer) clearTimeout(this.renderTimer);
    this.spinnerTimer = this.resizeTimer = this.renderTimer = null;
    if (this.interactive && this.isTty) {
      process.stdout.write(BRACKETED_PASTE_OFF + CURSOR_SHOW + ALT_SCREEN_OFF + `${ESC}[0m`);
      if (typeof process.stdin.setRawMode === "function") process.stdin.setRawMode(false);
    }
    this.interactive = false;
    this.rl.close();
  }

  /** Piped stdin: process lines strictly in order; answers to stdout, chrome to stderr. */
  private runNonTty(): void {
    this.rl.on("line", (line: string) => {
      this.lineQueue = this.lineQueue.then(async () => {
        if (this.running) await this.handleLine(line);
      });
    });
    this.rl.on("close", () => {
      void this.lineQueue.then(() => {
        this.running = false;
      });
    });
  }

  private termWidth(): number {
    return Math.max(40, process.stdout.columns || 80);
  }
  private termHeight(): number {
    return Math.max(12, process.stdout.rows || 24);
  }

  /** Word wrap; long words hard-split; existing newlines preserved. */
  private wrap(text: string, width: number): string[] {
    const out: string[] = [];
    for (const para of text.split("\n")) {
      if (para.length <= width) {
        out.push(para);
        continue;
      }
      let line = "";
      for (const word of para.split(/(\s+)/)) {
        if (line.length + word.length > width && line.trim()) {
          out.push(line.trimEnd());
          line = word.trimStart();
        } else {
          line += word;
        }
        while (line.length > width) {
          out.push(line.slice(0, width));
          line = line.slice(width);
        }
      }
      out.push(line);
    }
    return out;
  }

  private renderMessage(m: Msg, width: number): string[] {
    const content = m.content.replace(ANSI_RE, "");
    if (m.role === "welcome") {
      const [first, ...rest] = content.split("\n");
      return [this.paint("36;1", first), ...rest.map((l) => this.dim(l)), ""];
    }
    if (m.role === "pipeline") {
      return content.split("\n").map((l, i) => (i === 1 ? this.cyan(l) : this.dim(l)));
    }
    if (m.role === "tool") {
      return this.wrap(content, width).map((l) => this.gray(l));
    }
    const label =
      m.role === "user" ? this.paint("36;1", "you") :
      m.role === "assistant" ? this.paint("32;1", "aether") :
      this.paint("33;1", "system");
    const body = this.wrap(content, width - 2).map((l) => "  " + (m.role === "assistant" ? l : this.dim(l)));
    return [label, ...body, ""];
  }

  private paletteItems(): [string, string][] {
    if (!this.input.startsWith("/") || /[\s]/.test(this.input)) return [];
    const q = this.input.slice(1).toLowerCase();
    return Object.entries(CommandHandler)
      .filter(([name]) => name.startsWith(q))
      .map(([name, h]) => [name, h.help.replace(/^\/\S+\s*(?:\[[^\]]*\]|<[^>]*>)?\s*-\s*/, "")] as [string, string]);
  }

  private render(): void {
    if (!this.interactive || !this.isTty) return;
    const width = this.termWidth();
    const height = this.termHeight();
    const provider = this.router.getActiveProvider() ?? "auto";
    const model = this.router.getActiveModel() ?? "default";
    const mode = this.arenaMode ? "ARENA" : (this.agent.getMode?.() ?? "normal").toUpperCase();

    const header = truncate(` ✦ aether${this.version ? ` v${this.version}` : ""}  ${mode}  ${provider} / ${model}`, width);
    const palette = this.paletteItems().slice(0, 6);
    const inputLines = this.wrap(this.inputWithCursor(), width - 4).slice(-5);
    const chrome = 2 /* header+rule */ + palette.length + 1 /* rule */ + inputLines.length + 1 /* status */;
    const bodyHeight = Math.max(3, height - chrome - (this.thinking ? 1 : 0));

    const allLines: string[] = [];
    for (const m of this.messages.slice(-80)) allLines.push(...this.renderMessage(m, width - 2));
    const maxScroll = Math.max(0, allLines.length - bodyHeight);
    this.scrollUpLines = Math.min(this.scrollUpLines, maxScroll);
    const end = allLines.length - this.scrollUpLines;
    const visible = allLines.slice(Math.max(0, end - bodyHeight), end);

    const out: string[] = [this.bold(header), this.gray("─".repeat(width))];
    out.push(...visible.map((l) => " " + l));
    while (out.length < 2 + bodyHeight) out.push("");
    if (this.thinking) {
      const secs = Math.floor((Date.now() - this.thinkingSince) / 1000);
      const tok = this.streamedChars > 0 ? ` · ~${Math.round(this.streamedChars / 4)} tok` : "";
      out.push(this.yellow(` ${SPINNER[this.spinnerIdx % SPINNER.length]} ${this.activity}… ${secs}s${tok}`) + this.gray("  (Ctrl+C interrupt)"));
    }
    if (palette.length) {
      const nameW = Math.max(...palette.map(([n]) => n.length));
      palette.forEach(([name, help], i) => {
        const line = truncate(` ${i === this.paletteIndex ? "›" : " "} /${name.padEnd(nameW)}  ${help}`, width);
        out.push(i === this.paletteIndex ? this.cyan(line) : this.gray(line));
      });
    }
    out.push(this.gray("─".repeat(width)));
    inputLines.forEach((l, i) => out.push(i === 0 ? ` ${this.cyan("›")} ${l}` : `   ${l}`));
    const cwdShort = this.cwdDisplay().length > 34 ? "…" + this.cwdDisplay().slice(-33) : this.cwdDisplay();
    const ctxChars = this.session.messages.reduce((n, m) => n + messageText(m).length, 0);
    const left = ` ${provider} · ${model} · ⏵ ${mode.toLowerCase()} (shift+tab) · ${cwdShort} · ${this.session.messages.length} msgs · ctx ~${Math.round(ctxChars / 4)} tok${this.scrollUpLines ? ` · ↑${this.scrollUpLines} (PgDn)` : ""}`;
    const hints = "/ cmds · @file · !shell · Tab";
    const status = left.length + hints.length + 3 <= width ? left + " ".repeat(width - left.length - hints.length) + hints : truncate(left, width);
    out.push(this.gray(status));

    process.stdout.write(CLEAR + out.slice(0, height).join("\n"));
  }

  private inputWithCursor(): string {
    return this.input.slice(0, this.cursor) + "▌" + this.input.slice(this.cursor);
  }

  private scheduleRender(): void {
    if (this.renderTimer) return;
    this.renderTimer = setTimeout(() => {
      this.renderTimer = null;
      this.render();
    }, 40);
  }

  private startSpinner(activity = "thinking"): void {
    this.thinking = true;
    this.activity = activity;
    this.thinkingSince = Date.now();
    this.spinnerIdx = 0;
    if (!this.spinnerTimer) {
      this.spinnerTimer = setInterval(() => {
        this.spinnerIdx++;
        this.render();
      }, 120);
    }
    this.render();
  }

  private stopSpinner(): void {
    if (this.spinnerTimer) clearInterval(this.spinnerTimer);
    this.spinnerTimer = null;
    this.thinking = false;
  }

  // -- raw keyboard input ----------------------------------------------------
  private handleRawInput(chunk: string): void {
    let s = this.escBuffer + chunk;
    this.escBuffer = "";
    // Hold a trailing partial escape sequence for the next chunk.
    const partial = /\u001b(\[[0-9;?]*)$/.exec(s);
    if (partial && !s.endsWith("\u001b")) {
      this.escBuffer = partial[0];
      s = s.slice(0, s.length - partial[0].length);
    } else if (s.endsWith("\u001b") && s.length > 1) {
      this.escBuffer = "\u001b";
      s = s.slice(0, -1);
    }

    const paste = /\u001b\[200~([\s\S]*?)\u001b\[201~/.exec(s);
    if (paste) {
      this.insertText(paste[1].replace(/\r\n?/g, "\n"));
      s = s.replace(paste[0], "");
      if (!s) { this.render(); return; }
    }

    let i = 0;
    while (i < s.length) {
      const ch = s[i];
      if (ch === ESC) {
        const rest = s.slice(i);
        const seq = /^\u001b(\[[0-9;?]*[A-Za-z~]|\r|\n|.)/.exec(rest);
        if (!seq) { this.onEscape(); break; }
        this.onEscapeSequence(seq[0]);
        i += seq[0].length;
        continue;
      }
      if (ch === "\r" || ch === "\n") { this.submitLine(); i++; continue; }
      if (ch === "\u0003") { this.onCtrlC(); i++; continue; }
      if (ch === "\u0004") { if (!this.input) this.exit(0); else this.deleteChar(); i++; continue; }
      if (ch === "\u007f" || ch === "\u0008") { this.backspace(); i++; continue; }
      if (ch === "\t") { this.onTab(); i++; continue; }
      if (ch === "\u0001") { this.cursor = 0; i++; continue; } // Ctrl+A
      if (ch === "\u0005") { this.cursor = this.input.length; i++; continue; } // Ctrl+E
      if (ch === "\u0015") { this.input = this.input.slice(this.cursor); this.cursor = 0; i++; continue; } // Ctrl+U
      if (ch === "\u000b") { this.input = this.input.slice(0, this.cursor); i++; continue; } // Ctrl+K
      if (ch === "\u0017") { this.deleteWord(); i++; continue; } // Ctrl+W
      if (ch === "\u000c") { this.messages = [{ role: "welcome", content: this.welcomeText() }]; this.scrollUpLines = 0; this.render(); i++; continue; } // Ctrl+L clear display (session kept)
      if (ch === "?" && !this.input) { this.showShortcuts(); i++; continue; }
      if (ch >= " ") {
        // Consume a run of printable text at once (paste without markers).
        let j = i;
        while (j < s.length && s[j] >= " " && s[j] !== "\u007f") j++;
        this.insertText(s.slice(i, j));
        i = j;
        continue;
      }
      i++;
    }
    this.render();
  }

  private onEscape(): void {
    if (this.paletteItems().length) this.paletteIndex = 0;
    this.input = "";
    this.cursor = 0;
  }

  private onEscapeSequence(seq: string): void {
    const palette = this.paletteItems();
    switch (seq) {
      case `${ESC}[A`: // up
        if (palette.length) this.paletteIndex = Math.max(0, this.paletteIndex - 1);
        else this.historyStep(1);
        break;
      case `${ESC}[B`: // down
        if (palette.length) this.paletteIndex = Math.min(palette.length - 1, this.paletteIndex + 1);
        else this.historyStep(-1);
        break;
      case `${ESC}[C`: this.cursor = Math.min(this.input.length, this.cursor + 1); break;
      case `${ESC}[D`: this.cursor = Math.max(0, this.cursor - 1); break;
      case `${ESC}[H`: case `${ESC}[1~`: this.cursor = 0; break;
      case `${ESC}[F`: case `${ESC}[4~`: this.cursor = this.input.length; break;
      case `${ESC}[3~`: this.deleteChar(); break;
      case `${ESC}[5~`: this.scrollUpLines += Math.max(5, this.termHeight() - 8); break;
      case `${ESC}[6~`: this.scrollUpLines = Math.max(0, this.scrollUpLines - Math.max(5, this.termHeight() - 8)); break;
      case `${ESC}\r`: case `${ESC}\n`: this.insertText("\n"); break; // Alt+Enter
      case `${ESC}[Z`: this.cycleMode(); break; // Shift+Tab: cycle execution mode
      default: break;
    }
  }

  private cycleMode(): void {
    const order = ["normal", "plan", "yolo"];
    const cur = this.agent.getMode?.() ?? "normal";
    const next = order[(order.indexOf(cur) + 1) % order.length];
    try {
      this.agent.setMode(next);
      const note = next === "plan" ? "read-only: explores + plans, no writes/shell"
        : next === "yolo" ? "auto-approve everything (careful)"
        : "normal: full tools, destructive actions called out";
      this.messages.push({ role: "system", content: `⏵ mode: ${next} — ${note}` });
    } catch {
      this.messages.push({ role: "system", content: "Mode switching unavailable in this session." });
    }
    this.render();
  }

  private showShortcuts(): void {
    this.messages.push({ role: "system", content: [
      "Keyboard shortcuts",
      "  /            command palette (↑↓ select · Tab/Enter complete)",
      "  ?            this panel (empty prompt)",
      "  Shift+Tab    cycle mode: normal → plan (read-only) → yolo (auto-approve)",
      "  @file        attach file context      !cmd   run shell command",
      "  ↑ / ↓        history (or palette)     PgUp/PgDn  scroll transcript",
      "  Ctrl+A/E/U/K/W  line editing          Alt+Enter  newline",
      "  Ctrl+L       clear display            Ctrl+C  interrupt / clear input",
      "  Ctrl+D       exit (empty prompt)      Esc     clear input",
      "  Tab          complete command / cycle provider",
    ].join("\n") });
    this.render();
  }

  private onCtrlC(): void {
    if (this.thinking) {
      if (this.ctrlCArmed) this.exit(130);
      this.ctrlCArmed = true;
      this.messages.push({ role: "system", content: "Still working (no cancel signal yet) — Ctrl+C again to exit." });
      return;
    }
    this.ctrlCArmed = false;
    if (this.input) {
      this.input = "";
      this.cursor = 0;
    } else {
      this.messages.push({ role: "system", content: "Ctrl+D or /exit to quit." });
    }
  }

  private onTab(): void {
    const palette = this.paletteItems();
    if (palette.length) {
      this.input = "/" + palette[this.paletteIndex][0] + " ";
      this.cursor = this.input.length;
      this.paletteIndex = 0;
    } else {
      void this.cycleProvider();
    }
  }

  private insertText(text: string): void {
    this.paletteIndex = 0;
    this.historyIndex = -1;
    this.input = this.input.slice(0, this.cursor) + text + this.input.slice(this.cursor);
    this.cursor += text.length;
  }

  private backspace(): void {
    if (this.cursor === 0) return;
    this.input = this.input.slice(0, this.cursor - 1) + this.input.slice(this.cursor);
    this.cursor--;
    this.paletteIndex = 0;
  }

  private deleteChar(): void {
    if (this.cursor >= this.input.length) return;
    this.input = this.input.slice(0, this.cursor) + this.input.slice(this.cursor + 1);
  }

  private deleteWord(): void {
    const before = this.input.slice(0, this.cursor).replace(/\s*\S+\s*$/, "");
    this.input = before + this.input.slice(this.cursor);
    this.cursor = before.length;
  }

  private historyStep(dir: 1 | -1): void {
    if (!this.history.length) return;
    if (this.historyIndex === -1 && dir === 1) this.historyDraft = this.input;
    const next = this.historyIndex + dir;
    if (next < -1 || next >= this.history.length) return;
    this.historyIndex = next;
    this.input = next === -1 ? this.historyDraft : this.history[next];
    this.cursor = this.input.length;
  }

  private submitLine(): void {
    const text = this.input.trim();
    // Enter on a partial slash command completes it instead of erroring.
    const palette = this.paletteItems();
    if (palette.length && !CommandHandler[text.slice(1).toLowerCase()]) {
      this.input = "/" + palette[this.paletteIndex][0] + " ";
      this.cursor = this.input.length;
      this.paletteIndex = 0;
      return;
    }
    this.input = "";
    this.cursor = 0;
    this.paletteIndex = 0;
    if (!text) return;
    if (this.thinking) {
      this.messages.push({ role: "system", content: "Still working on the previous prompt — wait for it to finish." });
      this.input = text;
      this.cursor = text.length;
      return;
    }
    this.scrollUpLines = 0;
    void this.handleInput(text);
  }

  private async cycleProvider(): Promise<void> {
    const names = await this.router.getProviderNames();
    if (!Array.isArray(names) || names.length === 0) {
      this.showSystem("No providers available. Run /doctor.");
      return;
    }
    const current = this.router.getActiveProvider();
    const idx = current ? names.indexOf(current) : -1;
    const next = names[(idx + 1) % names.length];
    this.router.setActiveProvider(next);
    this.showSystem(`Provider: ${next}`);
  }

  // -- prompt handling ---------------------------------------------------------
  private async handleInput(text: string): Promise<void> {
    this.history.unshift(text);
    this.historyIndex = -1;
    this.ctrlCArmed = false;

    if (text.startsWith("!")) {
      const cmd = text.slice(1).trim();
      if (!cmd) { this.showSystem("Usage: !<shell command>"); return; }
      let out = "";
      try { out = execSync(cmd, { encoding: "utf8", timeout: 30000 }); }
      catch (e: any) { out = String(e.stdout ?? "") + String(e.stderr ?? e.message); }
      this.messages.push({ role: "tool", content: `$ ${cmd}\n${truncate(out.trimEnd(), 4000) || "(no output)"}` });
      this.render();
      return;
    }
    if (text.startsWith("/")) {
      await this.handleCommand(text);
      this.render();
      return;
    }
    if (this.arenaMode) {
      await this.runArena(text);
      return;
    }

    const plan = buildPipeline(text, { raw: !this.pipelineOn() });
    this.messages.push({ role: "user", content: text });
    if (this.pipelineOn() && (!plan.passthrough || plan.context.mentions.length > 0)) {
      this.messages.push({ role: "pipeline", content: formatPipelinePanel(plan, { color: false, width: this.termWidth() }) });
    }
    const history = this.session.messages.filter((m): m is Message => m.role !== "system");
    this.session.add({ role: "user", content: text });
    this.streamedChars = 0;
    this.startSpinner("thinking");

    let live: Msg | null = null;
    let assistantText = "";
    const toolCalls: any[] = [];
    try {
      for await (const chunk of this.agent.run(plan.enhanced, history)) {
        const c = chunk as ChatChunk & { result?: unknown };
        if (c.type === "text" && c.text) {
          assistantText += c.text;
          this.streamedChars += c.text.length;
          if (!live) { live = { role: "assistant", content: "" }; this.messages.push(live); }
          live.content += c.text;
          this.activity = "writing";
        } else if (c.type === "tool_call" && c.tool_call) {
          toolCalls.push(c.tool_call);
          live = null;
          this.activity = `running ${c.tool_call.function.name}`;
          this.toolStartedAt = Date.now();
          this.messages.push({ role: "tool", content: `◐ ${summarizeToolCall(c.tool_call.function.name, c.tool_call.function.arguments)}` });
        } else if ((c.type as string) === "tool_result") {
          const secs = this.toolStartedAt ? ((Date.now() - this.toolStartedAt) / 1000).toFixed(1) : "?";
          const failed = /^(error|failed|exception)/i.test(String(c.result ?? "").trim());
          this.activity = "thinking";
          this.messages.push({ role: "tool", content: `  ${failed ? "✗" : "✓"} ${summarizeToolResult(c.result ?? c.text ?? "")} (${secs}s)` });
        } else if (c.type === "error" && c.error) {
          this.messages.push({ role: "system", content: `✗ ${friendlyError(c.error)}\n  Try /doctor, /providers, or /combo select cloud.` });
        }
        this.scheduleRender();
      }
    } catch (err) {
      this.messages.push({ role: "system", content: `[error] ${friendlyError(err)}` });
    } finally {
      this.stopSpinner();
    }
    if (assistantText.trim()) {
      this.session.add({ role: "assistant", content: assistantText, tool_calls: toolCalls.length ? toolCalls : undefined });
    } else if (!toolCalls.length) {
      this.messages.push({ role: "system", content: "(no answer returned — try /providers or /doctor)" });
    }
    this.render();
  }

  private async runArena(text: string): Promise<void> {
    this.messages.push({ role: "user", content: text });
    const history = this.session.messages.filter((m): m is Message => m.role !== "system");
    this.session.add({ role: "user", content: text });
    const modelIds = this.allModelIds();
    if (modelIds.length < 2) {
      this.showSystem(`Arena needs at least 2 models. Found: ${modelIds.join(", ") || "(none)"}. See /models; /arena exit to return.`);
      return;
    }
    this.startSpinner("arena");
    const liveByModel = new Map<string, Msg>();
    try {
      const results: ArenaResult[] = await this.arena.compare(text, history, modelIds, (modelId, chunk) => {
        if (chunk.type === "text" && chunk.text) {
          let msg = liveByModel.get(modelId);
          if (!msg) { msg = { role: "assistant", content: `[${modelId}] ` }; liveByModel.set(modelId, msg); this.messages.push(msg); }
          msg.content += chunk.text;
          this.scheduleRender();
        }
      });
      this.messages.push({ role: "system", content: this.arena.render(results) });
    } catch (err) {
      this.messages.push({ role: "system", content: `[arena error] ${friendlyError(err)}` });
    } finally {
      this.stopSpinner();
      this.render();
    }
  }

  private allModelIds(): string[] {
    const ids = new Set<string>();
    for (const cfg of this.router.configs ?? []) {
      if (!cfg.enabled) continue;
      for (const m of cfg.models) ids.add(m);
    }
    return Array.from(ids);
  }

  /** Returns true when the command existed and ran without throwing. */
  async handleCommand(text: string): Promise<boolean> {
    const { command, args } = parseCommand(text);
    if (!command) {
      this.showSystem("Type /help for commands, or just type a prompt.");
      return false;
    }
    const handler = CommandHandler[command];
    if (!handler) {
      const near = suggestCommand(command);
      this.showSystem(`Unknown command: /${command}.${near ? ` Did you mean /${near}?` : ""} Type /help for available commands.`);
      return false;
    }
    const ctx: CommandContext = {
      tui: this,
      agent: this.agent,
      router: this.router,
      session: this.session,
      arena: this.arena,
      costTracker: this.costTracker,
      settings: this.settings,
      skills: this.skills,
    };
    try {
      const result = await handler.run(args, ctx);
      if (typeof result === "string" && result) this.showSystem(result);
      return true;
    } catch (err) {
      this.showSystem(`Command /${command} failed: ${friendlyError(err)}`);
      return false;
    }
  }

  /** One piped line. Answer → stdout; pipeline/tool/error chrome → stderr. */
  private async handleLine(line: string): Promise<void> {
    const text = line.trim();
    if (!text) return;
    if (text.startsWith("!")) {
      const cmd = text.slice(1).trim();
      try { process.stdout.write(execSync(cmd, { encoding: "utf8", timeout: 30000 })); }
      catch (e: any) { process.stdout.write(String(e.stdout ?? "")); process.stderr.write(String(e.stderr ?? e.message) + "\n"); }
      return;
    }
    if (text.startsWith("/")) {
      await this.handleCommand(text);
      return;
    }
    if (this.arenaMode) {
      await this.runArena(text);
      return;
    }
    const plan = buildPipeline(text, { raw: !this.pipelineOn() });
    if (this.pipelineOn() && (!plan.passthrough || plan.context.mentions.length > 0)) process.stderr.write(formatPipelinePanel(plan, { color: false }) + "\n");
    const history = this.session.messages.filter((m): m is Message => m.role !== "system");
    this.session.add({ role: "user", content: text });
    let assistantText = "";
    try {
      for await (const chunk of this.agent.run(plan.enhanced, history)) {
        const c = chunk as ChatChunk & { result?: unknown };
        if (c.type === "text" && c.text) {
          assistantText += c.text;
          process.stdout.write(c.text);
        } else if (c.type === "tool_call" && c.tool_call) {
          process.stderr.write(`\n⚙ ${summarizeToolCall(c.tool_call.function.name, c.tool_call.function.arguments)}\n`);
        } else if ((c.type as string) === "tool_result") {
          process.stderr.write(`  ↳ ${summarizeToolResult(c.result ?? c.text ?? "")}\n`);
        } else if (c.type === "error" && c.error) {
          process.stderr.write(`[error] ${friendlyError(c.error)}\n`);
        }
      }
    } catch (err) {
      process.stderr.write(`error: ${friendlyError(err)}\n`);
    }
    if (assistantText.trim()) this.session.add({ role: "assistant", content: assistantText });
    process.stdout.write("\n");
  }
}

export function createTUI(opts: TUIOptions): TUI {
  return new TUI(opts);
}

export async function runTUI(): Promise<void> {
  const cfg = getConfig();
  const router = new Router(cfg.providers, new HealthTracker());
  const registry = new ToolRegistry();
  for (const make of [makeReadFileTool, makeWriteFileTool, makeEditFileTool, makeListDirTool, makeBashTool]) {
    const tool = make(process.cwd());
    registry.register(tool.def, tool.execute);
  }
  const agent = new Agent(router, registry);
  const session = new Session();
  const arena = new Arena(router);
  const tui = new TUI({ agent, router, session, arena });
  tui.start();
}

// Re-exported for callers that expanded mentions through the TUI before.
export { expandMentions };
