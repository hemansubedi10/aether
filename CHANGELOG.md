# Changelog

## 1.6.0 - 2026-12-14
- **Update popup**: opening the CLI (TUI or one-shot) checks npm for a newer `@hemansubedi10/aethercli` (cached 6h in `~/.aether/update-check.json`, 1.5s timeout, silent offline) and shows a prominent popup with the update command + changelog link. `aether update` and `/update` check on demand. Opt out with `AETHER_NO_UPDATE_CHECK=1`; non-TTY prints one line; `NO_COLOR` respected.
- **Gateway console**: dashboard gains a Free Tiers view (free-access providers, connected state, recorded usage; remaining quota shown as unknown — never invented), live routing-order chain on Overview, per-provider usage bars, and copy-ready tool configs. 9 views total.
- **Combos with 8 routing strategies** (priority, round-robin, free-first, cheapest, fastest, least-used, last-known-good, random) — actually implemented in the router. Use any combo as a model: `combo:<name>`. New built-ins: `balanced` (round-robin), `fastest`.
- **Virtual models**: `auto`, `auto/fast`, `auto/cheap`, `auto/free`, `auto/local`, `auto/balanced` in `/v1/models`; the gateway `model` field is now honored (combo/auto-variant/real model routing) instead of ignored.
- **Connect your coding tool**: `aether configure <claude|codex|cursor|cline|continue|opencode|aider|openai|anthropic> [--write]` prints or merges (with backup) the config that points the tool at your local gateway. Same in dashboard Gateway view and `GET /api/tool-configs`.
- **Provider catalog**: 33 providers, 15 with free access (added GitHub Models, SiliconFlow, GLM, DashScope, SambaNova, Novita, Moonshot, MiniMax, StepFun + local LM Studio/llama.cpp/vLLM entries, disabled until you enable them). Free-access classification on every provider.
- **Token compression levels**: `off|lite|standard|aggressive` via `AETHER_COMPRESSION` or per-request header `x-aether-compression`; repeated-block dedup. Opt-in 60s response cache via `x-aether-cache: 1`.
- **Resilience**: per-model lockout (429/404/access errors bench that provider+model for 5 min), last-known-good tracking, quota-spreading least-used strategy.
- **TUI (agy-class UX)**: Shift+Tab cycles mode (normal → plan read-only → yolo), `?` shortcuts panel, working line names the activity with elapsed + streamed tokens, tool steps show ◐/✓/✗ with duration, status line shows mode + context estimate, Ctrl+L clears display, `/context` and `/diff` commands, `/usage` alias.
- 38 tests. Honest scale note: see `docs/feature-gap-map.md` for what Aether matches vs large gateways and what remains.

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
