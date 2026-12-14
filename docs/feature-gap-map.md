# Aether feature-gap map (honest)

Aether is a zero-dependency TypeScript CLI + local gateway built by one
developer. Large gateways (for example OmniRoute, with 505 catalog providers,
~21k commits and a full Next.js console) operate at a different scale.
This map says plainly what Aether matches in *shape*, what is partial, and
what is not there — no invented numbers.

## Matched in shape (working in Aether 1.6.0)

| Capability | Aether |
|---|---|
| One local endpoint, OpenAI + Anthropic formats | `POST /v1/chat/completions`, `POST /v1/messages`, `/v1/models`, `/health` |
| Virtual `auto` model + variants | `auto`, `auto/fast`, `auto/cheap`, `auto/free`, `auto/local`, `auto/balanced` |
| Combos usable as model names | `combo:<name>` runs the combo + its strategy |
| Routing strategies | 8 implemented: priority, round-robin, free-first, cheapest, fastest, least-used, last-known-good, random |
| Failover + circuit breaker | Failover before content, half-open probe, aggregated errors |
| Model lockout | 429/404/access errors bench that provider+model 5 min |
| Free-tiers view | 15 free-access providers, connected state, recorded usage |
| Quota awareness | Recorded per-provider usage; remaining quota shown as **unknown** (providers don't report it) |
| Token compression | 4 levels (off/lite/standard/aggressive), dedup, per-request header |
| Response cache | Opt-in `x-aether-cache: 1`, 60s |
| Coding-tool configs | `aether configure <tool> [--write]` for Claude Code, Codex, Cursor, Cline, Continue, OpenCode, Aider + env snippets |
| Dashboard console | 9 views, live routing-order chain, usage bars, activity log |
| Local-first keys | `~/.aether/keys.json` 0600 atomic, never shown back, cross-origin mutations blocked, binds 127.0.0.1 |
| MCP client + plugins | `~/.aether/mcp.json` tools join the agent loop; `.mjs` plugins |
| Update popup | npm check on CLI open, 6h cache, silent offline, opt-out |

## Partial

| Capability | Gap |
|---|---|
| Provider catalog | 33 providers (15 free-access) vs hundreds. Model IDs are catalog defaults — live `/models` refresh is authoritative; some endpoints not live-verified. |
| Strategies | 8 vs 22 in large gateways; no multi-factor auto scorer, fusion, or context-relay. |
| Compression | 4 levels vs multi-engine stacks; no semantic/LLM compression. |
| Usage analytics | Recorded requests/tokens/cost estimate; no p95 latency history, savings accounting, or quota reset tracking. |
| Health | Circuit breaker + model lockout; no per-key cooldown tiers or subscription quota windows. |

## Not present (and why)

- **OAuth/subscription providers** (ChatGPT/Claude/Gemini subscriptions): needs
  per-provider OAuth flows and ToS-sensitive session handling. Aether uses
  API keys + local models only.
- **MCP server / A2A / remote access / scoped API keys / IP filtering**:
  Aether is a local single-user gateway; exposing it remotely needs an auth
  design first.
- **Embeddings/images/audio/OCR APIs**: chat only today (embedding providers
  are catalogued but not served).
- **Desktop app/tray, i18n, MITM proxying for tools without base-URL support**:
  out of scope for a zero-dep CLI.
- **Auto-login to free providers with one Gmail**: not possible legitimately;
  each provider needs its own consent. Aether's Connect Center links to the
  official key pages and stores keys locally.

## agy (Google Antigravity CLI) UX comparison

Researched from public docs/cheat sheets (antigravity.google/docs and
community references). Aether matches the UX class where feasible:

- ✅ `/` palette with ↑↓ + Tab/Enter completion; grouped `/help`
- ✅ Shift+Tab mode cycling (agy: default/accept-edits/auto/plan; Aether: normal/plan read-only/yolo)
- ✅ `?` shortcuts panel on empty prompt; Ctrl+L clear; Ctrl+C interrupt; Ctrl+D exit; Esc clears input
- ✅ Working line names the activity (thinking / running <tool> / writing) with elapsed time + streamed token estimate
- ✅ Tool steps with ◐ running → ✓/✗ + duration
- ✅ Status line: provider · model · mode · cwd · messages · context estimate
- ✅ `/context` usage estimate, `/diff` git diff, `/usage` alias, `/compact`, `/mode`
- ❌ Interactive diff viewer with search/folding (Aether `/diff` is textual)
- ❌ Artifact review panel, background subagents/tasks panel, `/agents`, `/hooks`, `/permissions` allow-ask-deny editor, `/effort`, voice, keybinding editor
- ❌ Inline y/n approval per edit (Aether: plan mode is read-only, yolo auto-approves; normal mode relies on checkpoints)
- ❌ Session resume picker / rewind / fork (Aether has named sessions + checkpoints)
