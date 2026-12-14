<div align="center">

<img src="https://raw.githubusercontent.com/hemansubedi10/aether/main/assets/aether-banner.svg" alt="Aether Banner" width="100%">

# ⚡ Aether

### Every AI model. One terminal. Zero lock-in.

**A free, multi-provider AI coding agent for your terminal — install like KiloCode, run like Claude Code.**

[![npm version](https://img.shields.io/npm/v/@hemansubedi10/aethercli?style=for-the-badge&color=cb3837&logo=npm)](https://www.npmjs.com/package/@hemansubedi10/aethercli)
[![npm downloads](https://img.shields.io/npm/dm/@hemansubedi10/aethercli?style=for-the-badge&color=blue)](https://www.npmjs.com/package/@hemansubedi10/aethercli)
[![GitHub stars](https://img.shields.io/github/stars/hemansubedi10/aether?style=for-the-badge&color=gold)](https://github.com/hemansubedi10/aether/stargazers)
[![License](https://img.shields.io/github/license/hemansubedi10/aether?style=for-the-badge&color=orange)](https://github.com/hemansubedi10/aether/blob/main/LICENSE)
[![Node](https://img.shields.io/badge/Node-20%2B-339933?style=for-the-badge&logo=node.js&logoColor=white)](https://nodejs.org)

```bash
npm install -g @hemansubedi10/aethercli
aether
```

[🚀 Quick Start](#-quick-start) · [✨ Features](#-features) · [🎛️ Gateway](#️-aether-gateway--dashboard--one-endpoint) · [🔌 Plugins + MCP](#-plugins--mcp) · [⌨️ Commands](#️-slash-commands) · [❓ FAQ](#-faq)

</div>

---

## 🤔 Why Aether?

Every AI tool locks you into one provider, one bill, one rate limit. **Aether flips it:** connect *all* your models — local Ollama (unlimited, free, private), OpenRouter free tier, Groq, Gemini, and any OpenAI-compatible endpoint — behind **one CLI and one local gateway**. When one provider hits its limit, Aether fails over to the next automatically. You keep coding.

> 💡 **No API key? No problem.** Start with local Ollama or the built-in mock provider, then connect free cloud tiers from the dashboard whenever you're ready.

<img src="https://raw.githubusercontent.com/hemansubedi10/aether/main/assets/aether-router.svg" alt="Multi-provider routing with automatic failover" width="100%">

```mermaid
flowchart LR
    You["🧑‍💻 You<br/>aether CLI"] --> Router["⚡ Aether Router<br/>failover + circuit breaker"]
    Router --> Ollama["🦙 Ollama<br/>local · unlimited"]
    Router --> Free["🆓 Free tiers<br/>Groq · Gemini · OpenRouter"]
    Router --> Cloud["☁️ Any OpenAI-compatible endpoint"]
    Router --> Tools["🛠️ Agent tools<br/>files · bash · git · web · MCP"]
    Dash["🎛️ Dashboard<br/>localhost:31415"] -.-> Router
```

## 🚀 Quick Start

**1. Install** (Node.js 20+)

```bash
npm install -g @hemansubedi10/aethercli
```

**2. Run it**

```bash
aether                      # interactive TUI — press / for commands
aether "explain this repo"  # one-shot prompt
aether serve                # provider dashboard → http://localhost:31415/dashboard (PORT=xxxx to change)
```

**3. Connect a model** — pick your path:

<details>
<summary><b>🦙 Option A — Local & unlimited (Ollama)</b></summary>

```bash
ollama pull qwen2.5-coder:7b
aether "refactor this function"
```

Fully private, zero cost, zero rate limits. Aether auto-detects Ollama.

</details>

<details>
<summary><b>🆓 Option B — Free cloud tiers (dashboard Connect Center)</b></summary>

```bash
aether serve
# open http://localhost:31415/dashboard
```

One click opens each provider's official key page (OpenRouter, Groq, Gemini, Mistral, Cerebras, NVIDIA, Hugging Face, Together, Fireworks, DeepSeek, Cohere). Paste the key once — it stays on your machine in `~/.aether/keys.json`.

</details>

<details>
<summary><b>🧪 Option C — Just try it (mock provider)</b></summary>

```bash
AETHER_MOCK=1 aether "hello"
```

No model, no key — verifies the full agent loop instantly.

</details>

## ✨ Features

| | Feature | What it does |
|---|---|---|
| 🔀 | **Multi-provider routing** | Ollama, OpenRouter, any OpenAI-compatible endpoint. Switch live with `/model`, `/provider`. |
| 🛟 | **Automatic failover** | Provider throws or rate-limits? Router moves to the next. One clear error only if *everything* is down. |
| 💓 | **Circuit-breaker health** | Per-provider failure tracking with cooldown. `/providers` shows live status. |
| 🤖 | **Agentic tool loop** | `read_file`, `write_file`, `edit_file`, `list_dir`, `bash`, `glob`, `grep`, `web_search`, `vision`, `git`. |
| 🎛️ | **Gateway console + one endpoint** | 9-view dashboard (Overview routing chain, Providers, **Free Tiers**, Models, Combos, Usage, Gateway, Activity, Settings) at `localhost:31415/dashboard`; OpenAI **and** Anthropic compatible. |
| 🔀 | **Combos + 8 strategies** | priority · round-robin · free-first · cheapest · fastest · least-used · last-known-good · random. Use `combo:<name>` as the model anywhere. |
| ✦ | **Free tiers, honestly** | 33 providers, 15 with free access. Recorded usage is real; remaining quota is shown as *unknown*, never invented. |
| 🔔 | **Update popup** | New version on npm? The CLI tells you on open (cached, silent offline). `aether update` anytime. |
| 🔌 | **Plugins + MCP** | `.mjs` plugins in `~/.aether/plugins/`; any MCP server via `~/.aether/mcp.json`. |
| ⌨️ | **Claude/agy-style CLI** | `/` palette, `@file` mentions, `!shell`, history, status footer. |
| 🧠 | **Persistent memory** | Remembers you across sessions, locally. |
| 🎯 | **Plan / Yolo modes** | `--plan` step-by-step, `--yolo` autonomous, `/mode` to switch. |
| 💸 | **Token & cost tracker** | Per-provider/model tokens + estimated USD. `/cost` |
| 🏟️ | **Model arena** | Blind A/B voting, Elo leaderboard. `/arena` |
| ↩️ | **Checkpoints** | Snapshot before edits, roll back anytime. |
| 💾 | **Sessions & combos** | Named sessions and provider combos. |
| 🧭 | **Prompt pipeline** | Simple prompt → intent + repo context + plan + verify, shown transparently (`--raw` to disable). |
| 🗜️ | **Token saver** | Tool results compressed before eating your context. |

<img src="https://raw.githubusercontent.com/hemansubedi10/aether/main/assets/aether-arena.svg" alt="Live Model Arena" width="100%">

## 🎛️ Aether Gateway — dashboard + one endpoint

```bash
aether serve   # 🎛️ http://localhost:31415/dashboard
```

Point **any** AI tool at Aether and it inherits every provider you've connected:

```bash
# OpenAI-compatible
curl http://localhost:31415/v1/chat/completions \
  -H "Content-Type: application/json" \
  -d '{"model":"auto","messages":[{"role":"user","content":"hello"}]}'

# Anthropic-compatible
curl http://localhost:31415/v1/messages \
  -H "Content-Type: application/json" \
  -d '{"model":"auto","max_tokens":256,"messages":[{"role":"user","content":"hello"}]}'
```

Model `auto` = best available provider, failover included. Virtual models:
`auto/fast` · `auto/cheap` · `auto/free` · `auto/local` · `auto/balanced` ·
`combo:<name>` (runs that combo with its routing strategy).

**Connect your coding tool in one command:**

```bash
aether configure claude --write    # Claude Code → your gateway
aether configure codex --write     # Codex
aether configure cursor            # prints steps (Cursor is UI-configured)
# also: cline · continue · opencode · aider · openai · anthropic
```

Compression per request: header `x-aether-compression: off|lite|standard|aggressive`
(or `AETHER_COMPRESSION`). Opt-in response cache: `x-aether-cache: 1`.

## 🔌 Plugins + MCP

<details>
<summary><b>🧩 Write a plugin in 30 seconds</b></summary>

Drop `~/.aether/plugins/hello.mjs`:

```js
export default {
  name: "hello",
  tools: [{
    def: {
      name: "say_hello",
      description: "Greet someone by name",
      parameters: { type: "object", properties: { name: { type: "string" } }, required: ["name"] },
    },
    execute: async ({ name }) => `Hello, ${name}! 👋`,
  }],
};
```

Restart Aether — live. Check with `/plugins`, `/tools`.

</details>

<details>
<summary><b>🌐 Connect an MCP server (Claude Code format)</b></summary>

Create `~/.aether/mcp.json`:

```json
{
  "mcpServers": {
    "filesystem": {
      "command": "npx",
      "args": ["-y", "@modelcontextprotocol/server-filesystem", "/path/to/allowed/dir"]
    }
  }
}
```

Tools appear as `mcp__<server>__<tool>`. Only add plugins/servers you trust.

</details>

<details>
<summary><b>📚 Custom slash commands (skills)</b></summary>

Markdown files in `~/.aether/skills/` become reusable commands. `/skills` to browse, `/skill <name>` to run.

</details>

## ⌨️ Slash Commands

Type `/` in the TUI for the live palette. Highlights:

| Command | Does |
|---|---|
| `/help` | All commands (grouped) |
| `/model` · `/provider` · `/providers` | Switch + live health |
| `/connect` · `/keys` | Free providers, key management |
| `/mode` | Plan ↔ Yolo |
| `/compact` · `/clear` | Context control |
| `/tools` · `/plugins` | Everything the agent can call |
| `/doctor` | Diagnose your setup |
| `/cost` · `/stats` · `/context` · `/diff` | Tokens, cost, context usage, git diff |
| `/combo` | Combos + routing strategies |
| `/update` | Check npm for a newer Aether |
| `/arena` | Blind model A/B, Elo |
| `/init` | Scaffold project config |

Plus `@file` mentions, `!shell` inline, ↑↓ history, `?` shortcuts panel, and **Shift+Tab** to cycle mode (normal → plan read-only → yolo).

## 🏗️ How it works

```mermaid
flowchart TD
    CLI["⌨️ CLI / TUI"] --> Agent["🤖 Agent loop<br/>tools · memory · checkpoints"]
    GW["🎛️ Gateway server"] --> Router
    Agent --> Router["⚡ Router engine<br/>priority · failover · circuit breaker · token saver"]
    Router --> P1["🦙 Ollama"]
    Router --> P2["🆓 Free-tier clouds"]
    Router --> P3["☁️ OpenAI-compatible"]
    Agent --> MCP["🔌 MCP servers + plugins"]
```

Zero runtime dependencies. TypeScript, Node 20+. Keys, memory, sessions never leave your machine.

## ❓ FAQ

<details>
<summary><b>Is it really free?</b></summary>

Aether is free and open source. Local Ollama is unlimited on your hardware. Cloud free tiers have their own limits — Aether fails over between them so you rarely notice.

</details>

<details>
<summary><b>Where do my API keys go?</b></summary>

Only `~/.aether/keys.json` on your machine. No backend, no phone-home. Each connection uses the provider's official key page.

</details>

<details>
<summary><b>Can other tools use Aether as backend?</b></summary>

Yes — the Gateway speaks OpenAI and Anthropic protocols at `http://localhost:31415`, with failover included.

</details>

<details>
<summary><b>No provider available?</b></summary>

Run `/doctor`, or `aether serve` → dashboard Connect Center. Fastest: `ollama pull qwen2.5-coder:7b` or a free Groq/OpenRouter key.

</details>

## 🛠️ Development

```bash
git clone https://github.com/hemansubedi10/aether
cd aether && npm install && npm run build && npm test
```

## 🗺️ Roadmap

- [ ] OAuth device-flow providers (Copilot / Codex / Gemini CLI style)
- [ ] Usage & quota graphs in dashboard
- [ ] Combo strategies: round-robin, cheapest-first
- [ ] Trusted publishing from GitHub Actions

## 🤝 Contributing

Issues and PRs welcome. If Aether saved you from a rate limit, a ⭐ helps others find it.

## 📄 License

MIT © [Heman Subedi](https://github.com/hemansubedi10) — BSc Computer Science with AI, Softwarica College, Nepal 🇳🇵

<div align="center">

**Part of the Heman Universe** · [HeMan Vibes](https://github.com/hemansubedi10/HeMan-_Vibes-Release) 🎵 · Aura Rust 🌀 · Aether ⚡

</div>
