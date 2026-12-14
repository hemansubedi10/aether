import { spawn, type ChildProcessWithoutNullStreams } from "node:child_process";
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import type { ToolRegistry } from "./tools/registry.js";

/**
 * MCP (Model Context Protocol) client — the same plugin standard Claude Code
 * uses. Configure servers in ~/.aether/mcp.json using the familiar format:
 *
 * {
 *   "mcpServers": {
 *     "filesystem": {
 *       "command": "npx",
 *       "args": ["-y", "@modelcontextprotocol/server-filesystem", "/path/to/folder"]
 *     }
 *   }
 * }
 *
 * Each server's tools join the agent loop as mcp__<server>__<tool>.
 * Only configure servers you trust: they run with your permissions.
 */
export interface McpServerConfig {
  command: string;
  args?: string[];
  env?: Record<string, string>;
  cwd?: string;
  disabled?: boolean;
}

export function mcpConfigPath(): string {
  return path.join(os.homedir(), ".aether", "mcp.json");
}

export function readMcpConfig(file = mcpConfigPath()): Record<string, McpServerConfig> {
  try {
    const parsed = JSON.parse(fs.readFileSync(file, "utf8"));
    const servers = parsed?.mcpServers ?? parsed?.servers ?? {};
    return servers && typeof servers === "object" ? servers : {};
  } catch {
    return {};
  }
}

const REQUEST_TIMEOUT_MS = 30_000;

class McpStdioClient {
  private proc: ChildProcessWithoutNullStreams;
  private buffer = "";
  private nextId = 1;
  private pending = new Map<number, { resolve: (v: any) => void; reject: (e: Error) => void; timer: NodeJS.Timeout }>();
  private stderrTail = "";

  constructor(private name: string, cfg: McpServerConfig) {
    this.proc = spawn(cfg.command, cfg.args ?? [], {
      cwd: cfg.cwd,
      env: { ...process.env, ...(cfg.env ?? {}) },
      stdio: ["pipe", "pipe", "pipe"],
    });
    this.proc.stdout.setEncoding("utf8");
    this.proc.stdout.on("data", (chunk: string) => this.onData(chunk));
    this.proc.stderr.setEncoding("utf8");
    this.proc.stderr.on("data", (chunk: string) => {
      this.stderrTail = (this.stderrTail + chunk).slice(-2000);
    });
    this.proc.on("error", (err) => this.failAll(err));
    this.proc.on("exit", (code) => {
      if (this.pending.size) {
        this.failAll(new Error(`MCP server "${name}" exited (code ${code}). ${this.stderrTail.trim()}`));
      }
    });
    process.once("exit", () => { try { this.proc.kill(); } catch { /* already gone */ } });
    this.setRef(false); // an idle MCP server must never keep the CLI alive
  }

  private setRef(ref: boolean): void {
    const streams: any[] = [this.proc, this.proc.stdin, this.proc.stdout, this.proc.stderr];
    for (const s of streams) {
      if (ref) s.ref?.(); else s.unref?.();
    }
  }

  private onData(chunk: string): void {
    this.buffer += chunk;
    let idx: number;
    while ((idx = this.buffer.indexOf("\n")) >= 0) {
      const line = this.buffer.slice(0, idx).trim();
      this.buffer = this.buffer.slice(idx + 1);
      if (!line) continue;
      let msg: any;
      try { msg = JSON.parse(line); } catch { continue; }
      if (typeof msg.id === "number" && this.pending.has(msg.id)) {
        const entry = this.pending.get(msg.id)!;
        this.pending.delete(msg.id);
        if (this.pending.size === 0) this.setRef(false);
        clearTimeout(entry.timer);
        if (msg.error) entry.reject(new Error(msg.error.message ?? JSON.stringify(msg.error)));
        else entry.resolve(msg.result);
      }
      // Server notifications/requests are ignored for now (tools-only client).
    }
  }

  private failAll(err: Error): void {
    this.setRef(false);
    for (const entry of this.pending.values()) {
      clearTimeout(entry.timer);
      entry.reject(err);
    }
    this.pending.clear();
  }

  private send(payload: Record<string, any>): void {
    this.proc.stdin.write(JSON.stringify(payload) + "\n");
  }

  request(method: string, params: Record<string, any> = {}): Promise<any> {
    this.setRef(true);
    const id = this.nextId++;
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        this.pending.delete(id);
        if (this.pending.size === 0) this.setRef(false);
        reject(new Error(`MCP server "${this.name}" timed out on ${method} (${REQUEST_TIMEOUT_MS / 1000}s)`));
      }, REQUEST_TIMEOUT_MS);
      this.pending.set(id, { resolve, reject, timer });
      this.send({ jsonrpc: "2.0", id, method, params });
    });
  }

  notify(method: string, params: Record<string, any> = {}): void {
    this.send({ jsonrpc: "2.0", method, params });
  }

  async initialize(): Promise<void> {
    await this.request("initialize", {
      protocolVersion: "2024-11-05",
      capabilities: {},
      clientInfo: { name: "aether", version: "1.3.0" },
    });
    this.notify("notifications/initialized");
  }

  async listTools(): Promise<Array<{ name: string; description?: string; inputSchema?: Record<string, any> }>> {
    const result = await this.request("tools/list");
    return Array.isArray(result?.tools) ? result.tools : [];
  }

  async callTool(tool: string, args: Record<string, any>): Promise<string> {
    const result = await this.request("tools/call", { name: tool, arguments: args ?? {} });
    const parts: string[] = [];
    for (const block of result?.content ?? []) {
      if (block?.type === "text" && typeof block.text === "string") parts.push(block.text);
      else if (block) parts.push(JSON.stringify(block));
    }
    const text = parts.join("\n") || JSON.stringify(result ?? {});
    return result?.isError ? `ERROR: ${text}` : text;
  }

  close(): void {
    try { this.proc.kill(); } catch { /* already gone */ }
  }
}

/** Connect every configured MCP server and register its tools. Never throws. */
export async function loadMcpServers(
  registry: ToolRegistry,
  servers: Record<string, McpServerConfig> = readMcpConfig(),
): Promise<string[]> {
  const loaded: string[] = [];
  for (const [name, cfg] of Object.entries(servers)) {
    if (!cfg?.command || cfg.disabled) continue;
    try {
      const client = new McpStdioClient(name, cfg);
      await client.initialize();
      const tools = await client.listTools();
      for (const tool of tools) {
        if (!tool?.name) continue;
        registry.register(
          {
            name: `mcp__${name}__${tool.name}`,
            description: tool.description ?? `MCP tool ${tool.name} from server ${name}`,
            parameters: tool.inputSchema ?? { type: "object", properties: {} },
          },
          (args) => client.callTool(tool.name, args),
        );
      }
      loaded.push(`${name} (${tools.length} tools)`);
    } catch (err) {
      loaded.push(`${name} (failed: ${(err as Error).message})`);
    }
  }
  return loaded;
}
