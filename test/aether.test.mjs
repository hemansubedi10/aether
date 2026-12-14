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
