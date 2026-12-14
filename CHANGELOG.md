# Changelog

## 1.5.0 - 2026-12-14
- Provider management dashboard rebuilt: sidebar UI with Overview, Providers (connect/test/disconnect all 21 catalog providers), Models, Combos, Usage, Gateway/API, Activity, Settings — every control backed by real `/api/*` endpoints; PORT env honored; binds 127.0.0.1 by default.
- CLI/TUI fixed and polished: visible typing/paste, coalesced streaming, sequential piped stdin, plain non-TTY output, exit codes, `--raw/--provider/--model`, grouped help, aligned /providers + /doctor tables.
- Transparent prompt pipeline: intent classification + repo context + plan/verify instruction shown to the user (`--raw` or `AETHER_NO_PIPELINE=1` to disable).
- Backend managed properly: provider state model (key/healthy/circuit), failover only before content, aggregated errors, 0600 atomic key storage, plan mode truly read-only, tool errors fed back, tool-result display. 29 tests.

## 1.3.0 - 2026-12-14
- MCP client: configure servers in `~/.aether/mcp.json` (Claude Code format); their tools join the agent loop as `mcp__<server>__<tool>`. Idle servers never keep the CLI alive. 7 tests passing.

## 1.1.0 - 2026-12-14
- First run no longer hangs: cloud providers without a connected key are skipped instead of tried one by one (was minutes; now instant, with a clear quick-start message).
- Added offline mock provider (`AETHER_MOCK=1`) to verify install, agent loop and tools with no model or key.
- `/providers` and model listing run in parallel over usable providers only.
- Provider first-byte timeout 120s -> 45s; sane default Ollama models (qwen2.5-coder:7b first).
- CLI/server bins get shebangs; `npm test` added (5 tests: router, keyless skip, circuit breaker, CLI, one-shot).
- README install instructions corrected to commands that actually work.

## 1.2.0 - 2026-12-14
- Aether Gateway: dashboard at /dashboard (connect providers, health, models, test chat), OpenAI /v1 + Anthropic /v1/messages, auto model, token-saver tool-result compression, `aether serve`.

## 1.4.0 - 2026-12-14
- agy/Claude-style CLI: slash palette with Tab completion, @file mentions, !shell, input history, status footer; new /clear /compact /mode /tools /plugins /doctor /init commands.
