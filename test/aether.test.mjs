import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";

process.env.AETHER_MOCK = "1";
process.env.HOME = fs.mkdtempSync(path.join(os.tmpdir(), "aether-test-"));

const { RouterEngine } = await import("../dist/router-engine.js");
const { HealthTracker } = await import("../dist/health.js");

test("mock provider answers through the router", async () => {
  const engine = new RouterEngine(undefined, new HealthTracker());
  const result = await engine.chat([{ role: "user", content: "hello aether" }], []);
  assert.match(result.text, /aether-mock/);
  assert.equal(result.provider, "aether-mock");
});

test("keyless cloud providers are skipped, not tried", async () => {
  const engine = new RouterEngine(undefined, new HealthTracker());
  const result = await engine.chat([{ role: "user", content: "hi" }], []);
  assert.equal(result.attempts.length, 1);
});

test("circuit breaker opens after repeated failures", () => {
  const h = new HealthTracker();
  for (let i = 0; i < 5; i++) h.recordFailure("p", "boom");
  assert.equal(h.isAvailable("p"), false);
});

test("CLI --help and --version work", () => {
  const help = execFileSync("node", ["dist/index.js", "--help"], { encoding: "utf8" });
  assert.match(help, /Aether/);
  const version = execFileSync("node", ["dist/index.js", "--version"], { encoding: "utf8" });
  assert.match(version, /aether-ai \d+\.\d+\.\d+/);
});

test("CLI one-shot with mock completes fast", () => {
  const out = execFileSync("node", ["dist/index.js", "hello"], {
    encoding: "utf8",
    env: { ...process.env, AETHER_MOCK: "1" },
    timeout: 15000,
  });
  assert.match(out, /aether-mock/);
});

test("gateway dashboard, status and Anthropic format", async () => {
  const { createServer } = await import("../dist/server.js");
  const { compressToolResults } = await import("../dist/tokensaver.js");
  const server = createServer();
  await new Promise((r) => server.listen(0, r));
  const base = `http://localhost:${server.address().port}`;
  try {
    const dash = await (await fetch(base + "/dashboard")).text();
    assert.match(dash, /All models connected/);
    const status = await (await fetch(base + "/api/status")).json();
    assert.ok(status.models.includes("auto"));
    const msg = await (await fetch(base + "/v1/messages", {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ model: "auto", max_tokens: 50, messages: [{ role: "user", content: "hi" }] }),
    })).json();
    assert.equal(msg.type, "message");
    assert.match(msg.content[0].text, /aether-mock/);
  } finally { server.close(); }
  const big = [{ role: "tool", content: "x\n".repeat(5000) }];
  assert.ok(compressToolResults(big)[0].content.length < 7000);
});

test("MCP client connects a stdio server and calls its tool", async () => {
  const { loadMcpServers } = await import("../dist/mcp.js");
  const { ToolRegistry } = await import("../dist/tools/registry.js");
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "aether-mcp-"));
  const serverFile = path.join(dir, "fake-mcp.mjs");
  fs.writeFileSync(serverFile, `
import readline from "node:readline";
const rl = readline.createInterface({ input: process.stdin });
rl.on("line", (line) => {
  const msg = JSON.parse(line);
  if (msg.method === "initialize") reply(msg.id, { protocolVersion: "2024-11-05", capabilities: {}, serverInfo: { name: "fake", version: "1" } });
  else if (msg.method === "tools/list") reply(msg.id, { tools: [{ name: "echo", description: "Echo text", inputSchema: { type: "object", properties: { text: { type: "string" } }, required: ["text"] } }] });
  else if (msg.method === "tools/call") reply(msg.id, { content: [{ type: "text", text: "echo:" + msg.params.arguments.text }] });
  function reply(id, result) { process.stdout.write(JSON.stringify({ jsonrpc: "2.0", id, result }) + "\\n"); }
});
`);
  const registry = new ToolRegistry();
  const loaded = await loadMcpServers(registry, { fake: { command: "node", args: [serverFile] } });
  assert.match(loaded[0], /fake \(1 tools\)/);
  assert.equal(await registry.executeTool("mcp__fake__echo", { text: "hi" }), "echo:hi");
});
