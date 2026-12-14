// Aether dashboard: local provider-management interface served at /dashboard.
// Original Aether design. Vanilla JS against the management API in
// src/server.ts; every control calls a real endpoint, and every number shown
// comes from the gateway (key configured, routable, and healthy are kept as
// separate states - a saved key is never presented as a working connection).
export const DASHBOARD_HTML = `<!doctype html>
<html lang="en"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>Aether Gateway — Providers, Models, Combos</title>
<link rel="icon" href="data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 32 32'%3E%3Cdefs%3E%3ClinearGradient id='g' x1='0' y1='0' x2='1' y2='1'%3E%3Cstop offset='0' stop-color='%23ff7a18'/%3E%3Cstop offset='.52' stop-color='%23ff2e88'/%3E%3Cstop offset='1' stop-color='%238b3dff'/%3E%3C/linearGradient%3E%3C/defs%3E%3Crect width='32' height='32' rx='9' fill='url(%23g)'/%3E%3Ctext x='16' y='22' font-family='sans-serif' font-size='16' font-weight='800' fill='white' text-anchor='middle'%3EA%3C/text%3E%3C/svg%3E">
<style>
:root{
  --bg:#07060d; --bg2:#0d0a1a; --glass:rgba(255,255,255,.055); --glass2:rgba(255,255,255,.085);
  --line:rgba(255,255,255,.13); --line2:rgba(255,255,255,.22);
  --ink:#f6f3ff; --mut:#b8b1cc; --dim:#8d84a8;
  --ok:#3ddc97; --bad:#ff7a7a; --warn:#ffb454; --info:#7ab8ff;
  --grad:linear-gradient(92deg,#ff7a18,#ff2e88 52%,#8b3dff);
  --radius:18px; --shadow:0 18px 50px rgba(0,0,0,.45);
}
*{box-sizing:border-box}
html{scroll-behavior:smooth}
body{margin:0;color:var(--ink);font-family:Inter,system-ui,-apple-system,"Segoe UI",sans-serif;
  background:
    radial-gradient(900px 520px at 88% -10%,rgba(139,61,255,.30),transparent 60%),
    radial-gradient(820px 520px at -12% 18%,rgba(255,46,136,.16),transparent 60%),
    radial-gradient(700px 460px at 55% 115%,rgba(255,122,24,.10),transparent 60%),
    var(--bg);
  min-height:100vh}
a{color:#ffb1d6}
button{font:inherit}
:focus-visible{outline:2px solid #ff2e88;outline-offset:2px;border-radius:8px}
.layout{display:grid;grid-template-columns:252px minmax(0,1fr);min-height:100vh}
/* Sidebar */
.sidebar{position:sticky;top:0;height:100vh;padding:22px 16px;display:flex;flex-direction:column;gap:18px;
  background:rgba(10,8,20,.72);border-right:1px solid var(--line);backdrop-filter:blur(16px);z-index:30}
.brand{display:flex;align-items:center;gap:12px;padding:2px 6px}
.logo{width:42px;height:42px;border-radius:13px;background:var(--grad);display:grid;place-items:center;
  font-weight:900;font-size:1.25rem;color:#fff;box-shadow:0 10px 26px rgba(255,46,136,.35);flex:none}
.brand h1{font-size:1.12rem;margin:0;letter-spacing:.2px}
.brand p{margin:1px 0 0;color:var(--dim);font-size:.76rem}
.nav{display:flex;flex-direction:column;gap:4px}
.nav button{display:flex;align-items:center;gap:11px;width:100%;text-align:left;background:transparent;border:1px solid transparent;
  color:var(--mut);padding:10px 12px;border-radius:12px;cursor:pointer;font-weight:650;font-size:.93rem;transition:.15s}
.nav button:hover{background:var(--glass);color:var(--ink)}
.nav button[aria-current="page"]{background:var(--glass2);color:#fff;border-color:var(--line)}
.nav button[aria-current="page"] .nav-ic{background:var(--grad);color:#fff}
.nav-ic{width:28px;height:28px;border-radius:9px;background:rgba(255,255,255,.07);display:grid;place-items:center;font-size:.85rem;flex:none}
.nav .count{margin-left:auto;font-size:.72rem;color:var(--dim);background:rgba(255,255,255,.07);padding:2px 8px;border-radius:999px}
.side-foot{margin-top:auto;color:var(--dim);font-size:.76rem;line-height:1.55;padding:0 6px}
.side-foot code{color:var(--mut)}
/* Main + topbar */
.main{min-width:0;display:flex;flex-direction:column}
.topbar{position:sticky;top:0;z-index:20;display:flex;align-items:center;gap:14px;flex-wrap:wrap;
  padding:14px 26px;background:rgba(9,7,18,.78);border-bottom:1px solid var(--line);backdrop-filter:blur(16px)}
.topbar h2{margin:0;font-size:1.22rem}
.topbar .sub{color:var(--dim);font-size:.82rem;margin-top:1px}
.search{margin-left:auto;display:flex;align-items:center;gap:8px;background:rgba(0,0,0,.35);
  border:1px solid var(--line);border-radius:12px;padding:0 12px;min-width:min(320px,100%)}
.search input{flex:1;background:transparent;border:0;color:var(--ink);padding:10px 0;font:inherit;min-width:0}
.search input:focus{outline:none}
.search:focus-within{border-color:#ff2e88}
.pill{display:inline-flex;align-items:center;gap:7px;border:1px solid var(--line);border-radius:999px;
  padding:6px 12px;font-size:.8rem;color:var(--mut);background:var(--glass);white-space:nowrap}
.dot{width:9px;height:9px;border-radius:50%;background:#6b6484;flex:none}
.dot.on{background:var(--ok);box-shadow:0 0 10px var(--ok)}
.dot.off{background:var(--bad);box-shadow:0 0 10px rgba(255,122,122,.7)}
.dot.warn{background:var(--warn);box-shadow:0 0 10px rgba(255,180,84,.7)}
.content{padding:26px;max-width:1280px;width:100%;margin:0 auto}
.view{display:none}
.view.active{display:block;animation:fade .18s ease}
@keyframes fade{from{opacity:0;transform:translateY(4px)}to{opacity:1;transform:none}}
.hero{margin-bottom:20px}
.hero h3{font-size:clamp(1.55rem,3.4vw,2.3rem);margin:0 0 8px;line-height:1.15}
.grad{background:var(--grad);-webkit-background-clip:text;background-clip:text;color:transparent}
.hero p{color:var(--mut);max-width:52rem;margin:0;line-height:1.6}
.grid{display:grid;gap:16px}
.stats{grid-template-columns:repeat(auto-fit,minmax(178px,1fr));margin-bottom:16px}
.cols2{grid-template-columns:repeat(auto-fit,minmax(320px,1fr))}
.card{background:var(--glass);border:1px solid var(--line);border-radius:var(--radius);padding:18px;
  backdrop-filter:blur(12px);box-shadow:var(--shadow)}
.card h4{margin:0 0 6px;font-size:1rem}
.card .hint{color:var(--mut);font-size:.87rem;line-height:1.55;margin:0 0 12px}
.stat .label{color:var(--dim);font-size:.76rem;text-transform:uppercase;letter-spacing:.09em;font-weight:750}
.stat .value{font-size:1.9rem;font-weight:850;margin:6px 0 2px}
.stat .note{color:var(--mut);font-size:.83rem;line-height:1.45}
.mut{color:var(--mut)} .dim{color:var(--dim)} .small{font-size:.84rem}
.ok{color:var(--ok)} .bad{color:var(--bad)} .warn{color:var(--warn)}
code{background:rgba(0,0,0,.42);border:1px solid rgba(255,255,255,.07);padding:2px 7px;border-radius:7px;
  font-family:ui-monospace,SFMono-Regular,Menlo,Consolas,monospace;font-size:.86em;word-break:break-all}
pre{background:rgba(0,0,0,.42);border:1px solid rgba(255,255,255,.07);border-radius:14px;padding:14px;
  overflow:auto;white-space:pre-wrap;word-break:break-word;font-family:ui-monospace,Menlo,Consolas,monospace;font-size:.84rem;line-height:1.55;margin:10px 0}
.endpoint-row{display:flex;align-items:center;gap:10px;flex-wrap:wrap;padding:10px 0;border-bottom:1px solid rgba(255,255,255,.07)}
.endpoint-row:last-child{border-bottom:0}
.endpoint-row .grow{flex:1;min-width:200px}
/* Buttons + forms */
.btn{background:var(--glass2);border:1px solid var(--line2);color:var(--ink);font-weight:700;border-radius:11px;
  padding:9px 15px;cursor:pointer;transition:.15s;font-size:.9rem;display:inline-flex;align-items:center;gap:7px;text-decoration:none}
.btn:hover{border-color:rgba(255,255,255,.4);transform:translateY(-1px)}
.btn:disabled{opacity:.45;cursor:not-allowed;transform:none}
.btn.primary{background:var(--grad);border:0;color:#fff;box-shadow:0 10px 24px rgba(255,46,136,.28)}
.btn.danger{background:rgba(255,80,80,.13);border-color:rgba(255,122,122,.45);color:#ffb3b3}
.btn.ghost{background:transparent}
.btn.sm{padding:6px 11px;font-size:.83rem;border-radius:9px}
.btn-row{display:flex;gap:9px;flex-wrap:wrap;margin-top:13px}
input[type="text"],input[type="password"],select,textarea{width:100%;background:rgba(0,0,0,.38);
  border:1px solid var(--line);border-radius:12px;color:var(--ink);padding:11px 13px;font:inherit;margin:6px 0}
textarea{resize:vertical}
label.field{display:block;font-size:.84rem;font-weight:700;color:var(--mut);margin-top:10px}
select option{background:#17122b;color:var(--ink)}
.chips{display:flex;gap:8px;flex-wrap:wrap;margin:0 0 16px}
.chip{background:var(--glass);border:1px solid var(--line);color:var(--mut);border-radius:999px;
  padding:7px 14px;cursor:pointer;font-weight:700;font-size:.85rem}
.chip:hover{color:var(--ink)}
.chip[aria-pressed="true"]{background:var(--grad);color:#fff;border-color:transparent}
.badge{display:inline-flex;align-items:center;gap:6px;font-size:.72rem;font-weight:800;letter-spacing:.04em;
  text-transform:uppercase;border:1px solid var(--line);border-radius:999px;padding:3px 9px;color:var(--mut)}
.badge.ok{color:var(--ok);border-color:rgba(61,220,151,.45)}
.badge.bad{color:var(--bad);border-color:rgba(255,122,122,.45)}
.badge.warn{color:var(--warn);border-color:rgba(255,180,84,.45)}
.badge.mock{color:#fff;background:var(--grad);border:0}
.badge.local{color:var(--info);border-color:rgba(122,184,255,.45)}
.badge.free{color:var(--ok);border-color:rgba(61,220,151,.6);background:rgba(61,220,151,.08)}
.badge.strategy{color:#d8b4fe;border-color:rgba(216,180,254,.45)}
.bar{height:8px;border-radius:999px;background:rgba(255,255,255,.08);overflow:hidden;margin:6px 0}
.bar>i{display:block;height:100%;background:var(--grad);border-radius:999px}
.chain{display:flex;flex-wrap:wrap;align-items:center;gap:8px;margin:10px 0}
.chain .node{border:1px solid var(--line);border-radius:12px;padding:8px 12px;background:var(--glass);font-size:.85rem}
.chain .node.skip{opacity:.45}
.chain .arrow{color:var(--dim)}
/* Provider cards */
.providers{grid-template-columns:repeat(auto-fill,minmax(330px,1fr))}
.provider{display:flex;flex-direction:column}
.provider-head{display:flex;align-items:flex-start;gap:11px}
.avatar{width:40px;height:40px;border-radius:12px;flex:none;display:grid;place-items:center;font-weight:900;color:#fff;
  background:linear-gradient(135deg,rgba(255,122,24,.85),rgba(255,46,136,.85) 55%,rgba(139,61,255,.9))}
.provider-head h4{margin:0;font-size:1.02rem}
.provider-head .meta{color:var(--dim);font-size:.79rem;margin-top:2px;word-break:break-all}
.status-line{display:flex;align-items:center;gap:8px;margin:13px 0 4px;font-weight:750;font-size:.92rem}
.status-detail{color:var(--mut);font-size:.84rem;line-height:1.5;min-height:1.25em}
.model-pills{display:flex;flex-wrap:wrap;gap:6px;margin:11px 0 2px}
.model-pills span{font-size:.76rem;color:var(--mut);border:1px solid rgba(255,255,255,.1);
  background:rgba(0,0,0,.28);padding:3px 9px;border-radius:999px;max-width:100%;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.connect-box{display:none;margin-top:13px;padding:13px;border:1px dashed var(--line2);border-radius:14px;background:rgba(0,0,0,.25)}
.connect-box.open{display:block}
.connect-box p{margin:0 0 4px;color:var(--mut);font-size:.84rem;line-height:1.55}
.spacer{flex:1}
/* Tables */
.table-wrap{overflow:auto;border:1px solid var(--line);border-radius:var(--radius);background:var(--glass)}
table{width:100%;border-collapse:collapse;font-size:.9rem;min-width:640px}
th{text-align:left;color:var(--dim);font-size:.74rem;text-transform:uppercase;letter-spacing:.08em;
  padding:13px 16px;border-bottom:1px solid var(--line);white-space:nowrap}
td{padding:12px 16px;border-bottom:1px solid rgba(255,255,255,.06);vertical-align:top}
tr:last-child td{border-bottom:0}
tbody tr:hover{background:rgba(255,255,255,.03)}
/* States */
.empty,.error-box,.loading{border:1px dashed var(--line2);border-radius:var(--radius);padding:30px 22px;
  text-align:center;color:var(--mut);line-height:1.6;background:rgba(0,0,0,.18)}
.error-box{border-color:rgba(255,122,122,.5);color:#ffc9c9}
.spinner{width:22px;height:22px;border-radius:50%;border:3px solid rgba(255,255,255,.15);
  border-top-color:#ff2e88;margin:0 auto 12px;animation:spin .7s linear infinite}
@keyframes spin{to{transform:rotate(360deg)}}
.toolbar{display:flex;gap:10px;align-items:center;flex-wrap:wrap;margin-bottom:16px}
.toolbar .grow{flex:1}
.toolbar select{width:auto;margin:0;min-width:190px}
.check-grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(205px,1fr));gap:8px;margin:10px 0}
.check-item{display:flex;gap:9px;align-items:center;background:rgba(0,0,0,.28);border:1px solid var(--line);
  border-radius:11px;padding:9px 12px;font-size:.88rem;cursor:pointer}
.check-item input{accent-color:#ff2e88;width:16px;height:16px;flex:none}
/* Modal + toast */
.modal-back{position:fixed;inset:0;background:rgba(4,3,10,.72);backdrop-filter:blur(6px);z-index:60;
  display:none;place-items:center;padding:18px}
.modal-back.open{display:grid}
.modal{width:min(480px,100%);background:#14102a;border:1px solid var(--line2);border-radius:20px;
  padding:24px;box-shadow:var(--shadow)}
.modal h3{margin:0 0 9px;font-size:1.15rem}
.modal p{color:var(--mut);line-height:1.6;margin:0 0 8px}
#toasts{position:fixed;right:18px;bottom:18px;z-index:80;display:flex;flex-direction:column;gap:10px;max-width:min(420px,calc(100vw - 36px))}
.toast{background:#1a1436;border:1px solid var(--line2);border-left:4px solid #ff2e88;border-radius:14px;
  padding:13px 16px;box-shadow:var(--shadow);line-height:1.5;font-size:.9rem;animation:fade .18s ease}
.toast.ok{border-left-color:var(--ok)} .toast.err{border-left-color:var(--bad)}
.danger-zone{border-color:rgba(255,122,122,.45)}
.kv{display:grid;grid-template-columns:minmax(150px,220px) 1fr;gap:9px 16px;font-size:.9rem}
.kv dt{color:var(--dim);font-weight:700}.kv dd{margin:0;min-width:0}
@media (max-width:920px){
  .layout{grid-template-columns:1fr}
  .sidebar{position:static;height:auto;padding:16px}
  .nav{flex-direction:row;overflow-x:auto;padding-bottom:4px}
  .nav button{width:auto;white-space:nowrap}
  .nav .count{display:none}
  .side-foot{display:none}
  .content{padding:18px 14px 40px}
  .topbar{padding:12px 14px}
  .search{margin-left:0;width:100%}
  .providers{grid-template-columns:1fr}
  .kv{grid-template-columns:1fr}
}
@media (prefers-reduced-motion:reduce){*{animation:none!important;transition:none!important;scroll-behavior:auto!important}}
</style></head>
<body>
<div class="layout">
  <aside class="sidebar">
    <div class="brand">
      <div class="logo" aria-hidden="true">A</div>
      <div><h1>Aether Gateway</h1><p id="brand-sub">Local provider manager</p></div>
    </div>
    <nav class="nav" id="nav" aria-label="Dashboard sections">
      <button type="button" data-view="overview"><span class="nav-ic" aria-hidden="true">◈</span>Overview</button>
      <button type="button" data-view="providers"><span class="nav-ic" aria-hidden="true">⬢</span>Providers<span class="count" id="nav-provider-count"></span></button>
      <button type="button" data-view="freetiers"><span class="nav-ic" aria-hidden="true">✦</span>Free Tiers<span class="count" id="nav-free-count"></span></button>
      <button type="button" data-view="models"><span class="nav-ic" aria-hidden="true">☰</span>Models<span class="count" id="nav-model-count"></span></button>
      <button type="button" data-view="combos"><span class="nav-ic" aria-hidden="true">⛓</span>Combos</button>
      <button type="button" data-view="usage"><span class="nav-ic" aria-hidden="true">◔</span>Usage</button>
      <button type="button" data-view="gateway"><span class="nav-ic" aria-hidden="true">⇄</span>Gateway / API</button>
      <button type="button" data-view="activity"><span class="nav-ic" aria-hidden="true">≡</span>Activity / Logs</button>
      <button type="button" data-view="settings"><span class="nav-ic" aria-hidden="true">⚙</span>Settings</button>
    </nav>
    <div class="side-foot">
      Keys are stored only on this machine in <code>~/.aether/keys.json</code> and are never shown back here.
      A saved key is not proof a provider works — use <strong>Test</strong> for a live check.
    </div>
  </aside>
  <div class="main">
    <header class="topbar">
      <div>
        <h2 id="view-title">Overview</h2>
        <div class="sub" id="view-sub">Gateway health at a glance</div>
      </div>
      <span class="pill" id="gateway-pill"><span class="dot warn"></span><span>Checking gateway…</span></span>
      <label class="search">
        <span aria-hidden="true">⌕</span>
        <input id="search" type="text" placeholder="Search providers…" aria-label="Search current section" autocomplete="off">
      </label>
      <button class="btn" type="button" id="refresh-all">↻ Refresh</button>
    </header>
    <main class="content" id="content">
      <section class="view" id="view-overview" aria-labelledby="view-title">
        <div class="hero">
          <h3>All models. One endpoint.<br><span class="grad">Your CLI in front.</span></h3>
          <p>All models connected through a single local gateway: connect Ollama and cloud API providers once,
          and Aether routes every request by priority and health with automatic failover. Point Aether CLI —
          or any OpenAI/Anthropic-compatible tool — at this endpoint and use model <code>auto</code>.</p>
        </div>
        <div id="overview-body"><div class="loading"><div class="spinner"></div>Loading gateway status…</div></div>
      </section>

      <section class="view" id="view-providers">
        <div class="hero">
          <h3>Providers</h3>
          <p>Every provider in the Aether catalog. <strong>Key set</strong> means a key is stored or in the environment;
          <strong>healthy</strong> means a live probe just succeeded. They are different things — test after connecting.</p>
        </div>
        <div class="chips" id="provider-chips" role="group" aria-label="Filter providers"></div>
        <div id="providers-body"><div class="loading"><div class="spinner"></div>Loading providers…</div></div>
      </section>

      <section class="view" id="view-freetiers">
        <div class="hero">
          <h3>Free Tiers</h3>
          <p>Providers with free access in the Aether catalog, what you have connected, and the usage
          recorded on this machine. Providers do not report remaining quota to Aether, so remaining
          quota is shown as <strong>unknown</strong> — never invented.</p>
        </div>
        <div id="freetiers-body"><div class="loading"><div class="spinner"></div>Loading free tiers…</div></div>
      </section>

      <section class="view" id="view-models">
        <div class="hero">
          <h3>Models</h3>
          <p>Catalog models per provider, plus the virtual <code>auto</code> model that lets the gateway pick.
          Live refresh asks each routable provider for its current model list.</p>
        </div>
        <div class="toolbar">
          <select id="model-provider-filter" aria-label="Filter models by provider"></select>
          <button class="btn" type="button" id="models-live">↻ Refresh live models</button>
          <span class="mut small" id="models-note"></span>
        </div>
        <div id="models-body"><div class="loading"><div class="spinner"></div>Loading models…</div></div>
      </section>

      <section class="view" id="view-combos">
        <div class="hero">
          <h3>Combos</h3>
          <p>A combo is a named routing set. Selecting one rebuilds the gateway routing set from its providers.
          Restore full catalog routing any time from the active-combo banner.</p>
        </div>
        <div id="combos-body"><div class="loading"><div class="spinner"></div>Loading combos…</div></div>
        <div class="card" style="margin-top:16px">
          <h4>Create a combo</h4>
          <p class="hint">Pick the providers this combo may route to. Models default to each provider's first catalog model unless you list your own.</p>
          <label class="field" for="combo-name">Name</label>
          <input type="text" id="combo-name" placeholder="e.g. fast-cloud" maxlength="64">
          <label class="field" for="combo-desc">Description (optional)</label>
          <input type="text" id="combo-desc" placeholder="What is this combo for?" maxlength="200">
          <label class="field" for="combo-strategy">Routing strategy</label>
          <select id="combo-strategy">
            <option value="priority">Priority — catalog order, failover down the list</option>
            <option value="round-robin">Round-robin — rotate the starting provider each request</option>
            <option value="free-first">Free-first — local/free providers before paid</option>
            <option value="cheapest">Cheapest — lowest recorded cost first</option>
            <option value="fastest">Fastest — lowest measured latency first</option>
            <option value="least-used">Least-used — fewest recorded requests first (quota spreading)</option>
            <option value="last-known-good">Last-known-good — last provider that worked goes first</option>
            <option value="random">Random — shuffle order each request</option>
          </select>
          <label class="field">Providers</label>
          <div class="check-grid" id="combo-providers"></div>
          <label class="field" for="combo-models">Models (optional, comma separated)</label>
          <input type="text" id="combo-models" placeholder="Leave empty to use each provider's first model">
          <div class="btn-row"><button class="btn primary" type="button" id="combo-create">Create combo</button></div>
        </div>
      </section>

      <section class="view" id="view-usage">
        <div class="hero">
          <h3>Usage</h3>
          <p>Requests and tokens recorded on this machine from gateway and CLI traffic.
          Cost is an estimate from built-in prices — free and local providers are priced at $0.</p>
        </div>
        <div id="usage-body"><div class="loading"><div class="spinner"></div>Loading usage…</div></div>
      </section>

      <section class="view" id="view-gateway">
        <div class="hero">
          <h3>Gateway / API</h3>
          <p>One local endpoint, two wire formats. Use model <code>auto</code> and the gateway tries routable
          providers by priority, skipping unhealthy ones and failing over automatically.</p>
        </div>
        <div id="gateway-body"></div>
        <div class="card" style="margin-top:16px">
          <h4>Test chat</h4>
          <p class="hint">Sends a real request through <code>POST /v1/chat/completions</code> with model <code>auto</code>.</p>
          <label class="field" for="test-prompt">Prompt</label>
          <textarea id="test-prompt" rows="3">Hello from Aether — which provider answered?</textarea>
          <div class="btn-row"><button class="btn primary" type="button" id="test-send">Send via auto route</button></div>
          <pre id="test-out" aria-live="polite">Reply appears here.</pre>
        </div>
      </section>

      <section class="view" id="view-activity">
        <div class="hero">
          <h3>Activity / Logs</h3>
          <p>Recent gateway events from this process. In-memory only, cleared on restart.
          Prompts and key values are never logged.</p>
        </div>
        <div class="toolbar">
          <select id="activity-type-filter" aria-label="Filter activity by type">
            <option value="all">All event types</option>
            <option value="chat">Chat requests</option>
            <option value="provider">Provider / keys</option>
            <option value="combo">Combos</option>
            <option value="settings">Settings</option>
            <option value="health">Health</option>
            <option value="server">Server</option>
          </select>
          <button class="btn" type="button" id="activity-refresh">↻ Refresh</button>
          <span class="grow"></span>
          <button class="btn danger" type="button" id="activity-clear">Clear log</button>
        </div>
        <div id="activity-body"><div class="loading"><div class="spinner"></div>Loading activity…</div></div>
      </section>

      <section class="view" id="view-settings">
        <div class="hero">
          <h3>Settings</h3>
          <p>Where Aether keeps its local state, the CLI default model, and destructive actions.</p>
        </div>
        <div id="settings-body"><div class="loading"><div class="spinner"></div>Loading settings…</div></div>
      </section>
    </main>
  </div>
</div>

<div class="modal-back" id="modal-back">
  <div class="modal" role="dialog" aria-modal="true" aria-labelledby="modal-title">
    <h3 id="modal-title">Confirm</h3>
    <p id="modal-body"></p>
    <div id="modal-extra"></div>
    <div class="btn-row" style="justify-content:flex-end">
      <button class="btn ghost" type="button" id="modal-cancel">Cancel</button>
      <button class="btn primary" type="button" id="modal-confirm">Confirm</button>
    </div>
  </div>
</div>
<div id="toasts" aria-live="polite"></div>

<script>
"use strict";
var $ = function (id) { return document.getElementById(id); };
var state = {
  view: "overview", query: "", status: null, models: null, combos: null,
  usage: null, activity: null, settings: null, freeTiers: null, toolConfigs: null,
  providerFilter: "all", modelProvider: "all", activityType: "all"
};
var VIEW_META = {
  overview: ["Overview", "Gateway health at a glance", "Search providers…"],
  providers: ["Providers", "Connect, test and disconnect providers", "Search providers…"],
  freetiers: ["Free Tiers", "Free-access providers, connections and recorded usage", "Search free providers…"],
  models: ["Models", "Catalog and live models per provider", "Search models…"],
  combos: ["Combos", "Named routing sets", "Search combos…"],
  usage: ["Usage", "Recorded requests, tokens and estimated cost", "Search usage…"],
  gateway: ["Gateway / API", "Endpoints, examples and test chat", "Search endpoints…"],
  activity: ["Activity / Logs", "Recent gateway events (in-memory)", "Search activity…"],
  settings: ["Settings", "Local state, defaults and danger zone", "Search settings…"]
};
function esc(s) {
  return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) {
    return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c];
  });
}
function fmtNum(n) { return Number(n || 0).toLocaleString("en-US"); }
function fmtCost(n) {
  n = Number(n || 0);
  if (n === 0) return "$0.00";
  if (Math.abs(n) < 0.01) return "$" + n.toFixed(6);
  return "$" + n.toFixed(4);
}
function fmtTime(ts) {
  if (!ts) return "never";
  var d = new Date(ts);
  return d.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", second: "2-digit" });
}
function fmtDateTime(ts) { return ts ? new Date(ts).toLocaleString() : "—"; }
function toast(msg, kind) {
  var el = document.createElement("div");
  el.className = "toast" + (kind ? " " + kind : "");
  el.textContent = msg;
  $("toasts").appendChild(el);
  setTimeout(function () { el.remove(); }, 6500);
}
function api(path, opts) {
  opts = opts || {};
  var init = { method: opts.method || "GET", headers: {} };
  if (opts.body !== undefined) {
    init.headers["Content-Type"] = "application/json";
    init.body = JSON.stringify(opts.body);
  }
  return fetch(path, init).then(function (r) {
    return r.text().then(function (text) {
      var data = null;
      try { data = text ? JSON.parse(text) : null; } catch (e) { /* non-JSON */ }
      if (!r.ok) {
        var msg = (data && data.error && (data.error.message || data.error)) ||
          ("Request failed: HTTP " + r.status);
        throw new Error(msg);
      }
      return data;
    });
  });
}
function copyText(text, btn) {
  function done() {
    toast("Copied: " + text, "ok");
    if (btn) { var old = btn.textContent; btn.textContent = "Copied ✓"; setTimeout(function () { btn.textContent = old; }, 1600); }
  }
  if (navigator.clipboard && navigator.clipboard.writeText) {
    navigator.clipboard.writeText(text).then(done, function () { fallbackCopy(text); done(); });
  } else { fallbackCopy(text); done(); }
}
function fallbackCopy(text) {
  var ta = document.createElement("textarea");
  ta.value = text; ta.style.position = "fixed"; ta.style.opacity = "0";
  document.body.appendChild(ta); ta.select();
  try { document.execCommand("copy"); } catch (e) { /* clipboard unavailable */ }
  ta.remove();
}
var modalResolve = null;
function confirmModal(opts) {
  return new Promise(function (resolve) {
    modalResolve = resolve;
    $("modal-title").textContent = opts.title;
    $("modal-body").textContent = opts.body;
    var extra = $("modal-extra");
    extra.innerHTML = "";
    var confirmBtn = $("modal-confirm");
    confirmBtn.textContent = opts.confirmLabel || "Confirm";
    confirmBtn.className = "btn " + (opts.danger ? "danger" : "primary");
    if (opts.requireText) {
      var label = document.createElement("label");
      label.className = "field";
      label.textContent = 'Type ' + opts.requireText + " to confirm";
      var input = document.createElement("input");
      input.type = "text"; input.id = "modal-require"; input.autocomplete = "off";
      label.appendChild(input);
      extra.appendChild(label);
      confirmBtn.disabled = true;
      input.addEventListener("input", function () {
        confirmBtn.disabled = input.value.trim() !== opts.requireText;
      });
      setTimeout(function () { input.focus(); }, 30);
    } else {
      confirmBtn.disabled = false;
      setTimeout(function () { confirmBtn.focus(); }, 30);
    }
    $("modal-back").classList.add("open");
  });
}
function closeModal(result) {
  $("modal-back").classList.remove("open");
  if (modalResolve) { var r = modalResolve; modalResolve = null; r(result); }
}
$("modal-cancel").addEventListener("click", function () { closeModal(false); });
$("modal-confirm").addEventListener("click", function () { closeModal(true); });
$("modal-back").addEventListener("click", function (e) { if (e.target === this) closeModal(false); });
document.addEventListener("keydown", function (e) {
  if (e.key === "Escape" && $("modal-back").classList.contains("open")) closeModal(false);
});
function errorBox(msg, retryView) {
  return '<div class="error-box"><strong>Could not load.</strong><br>' + esc(msg) +
    '<div class="btn-row" style="justify-content:center"><button class="btn" type="button" data-retry="' +
    esc(retryView) + '">Retry</button></div></div>';
}
function loadingBox(label) {
  return '<div class="loading"><div class="spinner"></div>' + esc(label) + "</div>";
}
function matchesQuery(text) {
  if (!state.query) return true;
  return String(text).toLowerCase().indexOf(state.query.toLowerCase()) !== -1;
}

/* Navigation */
function showView(view) {
  if (!VIEW_META[view]) view = "overview";
  state.view = view;
  var buttons = document.querySelectorAll("#nav button");
  buttons.forEach(function (b) {
    if (b.getAttribute("data-view") === view) b.setAttribute("aria-current", "page");
    else b.removeAttribute("aria-current");
  });
  Object.keys(VIEW_META).forEach(function (v) {
    $("view-" + v).classList.toggle("active", v === view);
  });
  $("view-title").textContent = VIEW_META[view][0];
  $("view-sub").textContent = VIEW_META[view][1];
  $("search").placeholder = VIEW_META[view][2];
  if (location.hash !== "#/" + view) history.replaceState(null, "", "#/" + view);
  ensureLoaded(view);
}
$("nav").addEventListener("click", function (e) {
  var btn = e.target.closest("button[data-view]");
  if (btn) showView(btn.getAttribute("data-view"));
});
window.addEventListener("hashchange", function () {
  showView(location.hash.replace("#/", "") || "overview");
});
$("search").addEventListener("input", function () {
  state.query = this.value.trim();
  renderCurrent();
});
function renderCurrent() {
  if (state.view === "overview") renderOverview();
  else if (state.view === "providers") renderProviders();
  else if (state.view === "freetiers") renderFreeTiers();
  else if (state.view === "models") renderModels();
  else if (state.view === "combos") renderCombos();
  else if (state.view === "usage") renderUsage();
  else if (state.view === "activity") renderActivity();
  else if (state.view === "settings") renderSettings();
}
function ensureLoaded(view) {
  if (view === "freetiers" && !state.freeTiers) loadFreeTiers();
  if (view === "models" && !state.models) loadModels(false);
  if (view === "combos" && !state.combos) loadCombos();
  if (view === "usage" && !state.usage) loadUsage();
  if (view === "activity") loadActivity();
  if (view === "settings" && !state.settings) loadSettings();
  if (view === "gateway") renderGateway();
}
$("refresh-all").addEventListener("click", function () {
  var btn = this;
  btn.disabled = true; btn.textContent = "Refreshing…";
  loadStatus(true).then(function () {
    if (state.view === "freetiers") return loadFreeTiers();
    if (state.view === "models") return loadModels(false);
    if (state.view === "combos") return loadCombos();
    if (state.view === "usage") return loadUsage();
    if (state.view === "activity") return loadActivity();
    if (state.view === "settings") return loadSettings();
  }).then(function () {
    toast("Dashboard refreshed from the gateway.", "ok");
  }).catch(function (err) {
    toast(err.message, "err");
  }).then(function () {
    btn.disabled = false; btn.textContent = "↻ Refresh";
  });
});

/* Status / overview */
function loadStatus(refresh) {
  return api("/api/status" + (refresh ? "?refresh=1" : "")).then(function (data) {
    state.status = data;
    renderTopbar();
    renderOverview();
    renderProviders();
    renderComboProviderChoices();
    return data;
  }).catch(function (err) {
    $("gateway-pill").innerHTML = '<span class="dot off"></span><span>Gateway unreachable</span>';
    $("overview-body").innerHTML = errorBox(err.message, "overview");
    $("providers-body").innerHTML = errorBox(err.message, "providers");
    throw err;
  });
}
function renderTopbar() {
  var s = state.status;
  if (!s) return;
  var sum = s.summary;
  var dotClass = sum.healthy > 0 ? "on" : (sum.routable > 0 ? "off" : "warn");
  var label = sum.healthy + " of " + sum.routable + " routable providers healthy";
  if (s.mock) label += " · MOCK mode";
  $("gateway-pill").innerHTML = '<span class="dot ' + dotClass + '"></span><span>' + esc(label) + "</span>";
  $("brand-sub").textContent = "Local provider manager" + (s.version ? " · v" + s.version : "");
  $("nav-provider-count").textContent = sum.keyConfigured + "/" + sum.catalogProviders + " keyed";
  $("nav-model-count").textContent = String(sum.routableModels);
  if (s.freeTiers) $("nav-free-count").textContent = s.freeTiers.connectedFree + "/" + s.freeTiers.freeProviders + " connected";
}
function statCard(label, value, note) {
  return '<div class="card stat"><div class="label">' + esc(label) + '</div><div class="value">' +
    esc(value) + '</div><div class="note">' + esc(note) + "</div></div>";
}
function endpointRow(label, value, note) {
  return '<div class="endpoint-row"><div class="grow"><strong>' + esc(label) + "</strong>" +
    (note ? '<div class="mut small">' + esc(note) + "</div>" : "") +
    "</div><code>" + esc(value) + '</code>' +
    '<button class="btn sm" type="button" data-copy="' + esc(value) + '">Copy</button></div>';
}
function providerStatus(p) {
  if (p.isMock) return { dot: p.healthy === false ? "off" : "on", label: "Mock — offline test provider",
    detail: "Not a real model. Echoes prompts so you can verify the gateway with no key and no network. Disable by restarting without AETHER_MOCK=1." };
  if (p.kind === "embedding") return { dot: "", label: "Embedding-only — cannot chat",
    detail: (p.notes || "This provider serves embeddings, not chat completions, so it is never in the failover chain.") +
      (p.keyConfigured ? " A key is stored for it." : "") };
  if (!p.enabled) return { dot: "warn", label: "Disabled in catalog",
    detail: "This catalog entry is disabled" + (p.baseURL ? "" : " and has no base URL") + ", so it never receives traffic." + (p.keyConfigured ? " A key is stored for it." : "") };
  if (!p.inActiveRouting) return { dot: "warn", label: "Not in active routing set",
    detail: "A combo is selected that excludes this provider. " + (p.keyConfigured ? "Its key is saved." : "No key saved yet.") + " Select a combo that includes it, or restart the gateway, to route to it again." };
  if (p.requiresKey && !p.keyConfigured) return { dot: "", label: "No key connected",
    detail: "Connect an API key to make this provider routable." + (p.envVar ? " Or set " + p.envVar + " and restart." : "") };
  if (p.healthy === true) return { dot: "on", label: "Healthy — live probe passed",
    detail: (p.isLocal ? "Local server reachable." : "Key " + (p.keySource === "environment" ? "from environment (" + p.envVar + ")" : "stored on this machine") + " and the provider answered a health check.") +
      (p.latencyMs != null ? " Last test: " + p.latencyMs + " ms." : "") + " Checked " + fmtTime(p.healthCheckedAt) + "." };
  if (p.healthy === false) return { dot: "off", label: p.isLocal ? "Local server unreachable" : "Key set, but unhealthy",
    detail: (p.lastError ? "Last error: " + p.lastError + ". " : "") +
      (p.isLocal ? "Start Ollama, then Test again." : "The key is saved, but the provider did not pass its health check. Check the key, then Test again.") +
      " Checked " + fmtTime(p.healthCheckedAt) + "." };
  return { dot: "warn", label: "Routable — not checked yet",
    detail: "Press Test for a live health check." };
}
function renderOverview() {
  var s = state.status;
  if (!s) return;
  var sum = s.summary;
  var routable = s.providers.filter(function (p) { return p.routable; });
  var html = '<div class="grid stats">' +
    statCard("Healthy providers", sum.healthy + " / " + sum.routable,
      sum.unhealthy + " unhealthy · " + sum.unchecked + " unchecked (of routable)") +
    statCard("Keys configured", sum.keyConfigured + " / " + sum.catalogProviders,
      "Stored on this machine or in the environment. A key alone is not a working connection.") +
    statCard("Routable models", fmtNum(sum.routableModels),
      "Across routable providers · " + fmtNum(sum.catalogModels) + " catalog models total · plus auto") +
    statCard("Requests recorded", fmtNum(s.usage.requests),
      "Estimated cost so far: " + fmtCost(s.usage.totalCostUsd) + " (free/local priced at $0)") +
    "</div>";
  if (s.mock) {
    html += '<div class="card" style="margin-bottom:16px"><span class="badge mock">Mock mode</span> ' +
      '<span class="mut">AETHER_MOCK=1 is set, so the offline mock provider answers chat requests. ' +
      "It is labeled everywhere and is not a real model. Restart without it for real routing.</span></div>";
  }
  if (sum.routable === 0) {
    html += '<div class="empty" style="margin-bottom:16px"><strong>No provider can answer yet.</strong><br>' +
      "Start Ollama locally, or connect a free API key in Providers. Until then chat requests will fail with setup guidance." +
      '<div class="btn-row" style="justify-content:center"><button class="btn primary" type="button" data-goto="providers">Connect a provider</button></div></div>';
  }
  html += '<div class="grid cols2"><div class="card"><h4>Gateway endpoints</h4>' +
    '<p class="hint">Copy these into your tools. Model <code>auto</code> lets the gateway choose by priority and health.</p>' +
    endpointRow("OpenAI-compatible base URL", s.gateway.openAiBaseUrl, "For Codex, Cursor, Cline, OpenCode and OpenAI SDKs") +
    endpointRow("Anthropic-compatible base URL", s.gateway.anthropicBaseUrl, "For Claude Code (POST /v1/messages)") +
    endpointRow("Model", "auto", "Automatic provider selection with failover") +
    endpointRow("Dashboard", s.gateway.dashboardUrl, "This page") +
    '<div class="btn-row"><button class="btn" type="button" data-goto="gateway">API examples &amp; test chat</button></div></div>';
  html += '<div class="card"><h4>Routable now</h4>' +
    '<p class="hint">Providers the gateway may send traffic to, in priority order.' +
    (s.activeCombo ? " Active combo: <strong>" + esc(s.activeCombo) + "</strong>." : "") + "</p>";
  if (!routable.length) {
    html += '<p class="mut">None yet. Connect a provider or start Ollama.</p>';
  } else {
    html += routable.map(function (p) {
      var st = providerStatus(p);
      return '<div class="endpoint-row"><span class="dot ' + st.dot + '"></span>' +
        '<div class="grow"><strong>' + esc(p.displayName) + '</strong> <span class="dim small">' + esc(p.name) + "</span>" +
        '<div class="mut small">' + esc(st.label) + " · " + p.modelCount + " model(s)</div></div>" +
        '<button class="btn sm" type="button" data-action="test" data-name="' + esc(p.name) + '">Test</button></div>';
    }).join("");
  }
  html += '<div class="btn-row"><button class="btn" type="button" data-goto="providers">Manage providers</button>' +
    '<button class="btn" type="button" data-goto="activity">Recent activity</button></div></div></div>';
  if (s.routing && s.routing.order && s.routing.order.length) {
    var r = s.routing;
    html += '<div class="card" style="margin-top:16px"><h4>Live routing order</h4>' +
      '<p class="hint">Strategy <span class="badge strategy">' + esc(r.strategy) + "</span>" +
      (r.activeCombo ? " · combo <strong>" + esc(r.activeCombo) + "</strong>" : " · full catalog") +
      " — requests try providers left to right; greyed nodes are skipped (unhealthy, circuit open, or model locked).</p>" +
      '<div class="chain">' + r.order.map(function (n, i) {
        return (i ? '<span class="arrow">→</span>' : "") +
          '<span class="node' + (n.usable ? "" : " skip") + '" title="' + esc(n.reason || "") + '">' +
          "<strong>" + esc(n.provider) + "</strong>" +
          (n.freeAccess ? ' <span class="dim small">' + esc(n.freeAccess) + "</span>" : "") +
          (n.latencyMs != null ? ' <span class="dim small">' + n.latencyMs + "ms</span>" : "") +
          (n.usable ? "" : ' <span class="dim small">(' + esc(n.reason || "skipped") + ")</span>") +
          "</span>";
      }).join("") + "</div>" +
      '<p class="hint">Virtual models: ' +
      ["auto", "auto/fast", "auto/cheap", "auto/free", "auto/local", "auto/balanced"].map(function (m) {
        return '<button class="btn sm ghost" type="button" data-copy="' + m + '">' + m + "</button>";
      }).join(" ") +
      " — or any combo as <code>combo:&lt;name&gt;</code>. Click to copy.</p></div>";
  }
  $("overview-body").innerHTML = html;
}

/* Providers */
var PROVIDER_FILTERS = [
  ["all", "All"], ["routable", "Routable"], ["keyed", "Key set"], ["nokey", "No key"],
  ["healthy", "Healthy"], ["unhealthy", "Unhealthy"], ["local", "Local / mock"]
];
function renderProviderChips() {
  $("provider-chips").innerHTML = PROVIDER_FILTERS.map(function (f) {
    return '<button type="button" class="chip" data-pfilter="' + f[0] + '" aria-pressed="' +
      (state.providerFilter === f[0]) + '">' + f[1] + "</button>";
  }).join("");
}
$("provider-chips").addEventListener("click", function (e) {
  var btn = e.target.closest("button[data-pfilter]");
  if (!btn) return;
  state.providerFilter = btn.getAttribute("data-pfilter");
  renderProviders();
});
function providerMatchesFilter(p) {
  var f = state.providerFilter;
  if (f === "routable") return p.routable;
  if (f === "keyed") return p.keyConfigured;
  if (f === "nokey") return p.requiresKey && !p.keyConfigured;
  if (f === "healthy") return p.healthy === true;
  if (f === "unhealthy") return p.healthy === false;
  if (f === "local") return p.isLocal || p.isMock;
  return true;
}
function typeBadge(p) {
  if (p.isMock) return '<span class="badge mock">Mock</span>';
  if (p.isLocal) return '<span class="badge local">Local</span>';
  if (p.kind === "embedding") return '<span class="badge warn">Embedding</span>';
  if (!p.enabled) return '<span class="badge warn">Disabled</span>';
  return '<span class="badge">' + esc(p.type) + "</span>";
}
function keyBadge(p) {
  if (!p.requiresKey) return '<span class="badge local">No key needed</span>';
  if (p.keySource === "environment") return '<span class="badge ok">Key: environment</span>';
  if (p.keySource === "stored") return '<span class="badge ok">Key: stored</span>';
  return '<span class="badge">No key</span>';
}
function renderProviders() {
  renderProviderChips();
  var s = state.status;
  if (!s) return;
  var list = s.providers.filter(function (p) {
    return providerMatchesFilter(p) &&
      matchesQuery(p.name + " " + p.displayName + " " + p.type + " " + p.models.join(" "));
  });
  if (!list.length) {
    $("providers-body").innerHTML = '<div class="empty"><strong>No providers match.</strong><br>' +
      "Try a different filter or search.</div>";
    return;
  }
  $("providers-body").innerHTML = '<div class="grid providers">' + list.map(function (p) {
    var st = providerStatus(p);
    var initial = esc((p.displayName || p.name).charAt(0).toUpperCase());
    var models = p.models.slice(0, 4).map(function (m) {
      return "<span title=\\"" + esc(m) + '">' + esc(m) + "</span>";
    }).join("") + (p.modelCount > 4 ? "<span>+" + (p.modelCount - 4) + " more</span>" : "");
    var actions = "";
    if (p.requiresKey) {
      actions += '<button class="btn primary sm" type="button" data-action="connect" data-name="' + esc(p.name) + '">' +
        (p.keyConfigured ? "Replace key" : "Connect") + "</button>";
    }
    actions += '<button class="btn sm" type="button" data-action="test" data-name="' + esc(p.name) + '">Test</button>';
    if (p.signupUrl) {
      actions += '<a class="btn sm" href="' + esc(p.signupUrl) + '" target="_blank" rel="noopener noreferrer">' +
        (p.isLocal ? "Get Ollama ↗" : "Get API key ↗") + "</a>";
    }
    actions += '<button class="btn sm ghost" type="button" data-action="models" data-name="' + esc(p.name) + '">Models</button>';
    if (p.requiresKey && p.keySource === "stored") {
      actions += '<button class="btn sm danger" type="button" data-action="disconnect" data-name="' + esc(p.name) + '">Disconnect</button>';
    }
    var connectBox = "";
    if (p.requiresKey) {
      connectBox = '<div class="connect-box" id="connect-' + esc(p.name) + '">' +
        "<p>Paste your " + esc(p.displayName) + " API key. It is stored only on this machine " +
        "(<code>~/.aether/keys.json</code>), never shown back, and tested right after saving." +
        (p.signupUrl ? ' No key yet? <a href="' + esc(p.signupUrl) + '" target="_blank" rel="noopener noreferrer">Create one on the official site ↗</a>.' : "") +
        (p.envVar ? "<br>Alternative: set <code>" + esc(p.envVar) + "</code> in the environment and restart the gateway." : "") +
        "</p>" +
        '<label class="field" for="key-' + esc(p.name) + '">API key</label>' +
        '<input type="password" id="key-' + esc(p.name) + '" placeholder="Paste API key" autocomplete="off" spellcheck="false">' +
        '<div class="btn-row"><button class="btn primary sm" type="button" data-action="save-key" data-name="' + esc(p.name) + '">Save &amp; test connection</button>' +
        '<button class="btn sm ghost" type="button" data-action="cancel-connect" data-name="' + esc(p.name) + '">Cancel</button></div></div>';
    }
    var localHint = p.isLocal
      ? '<p class="status-detail">No key needed. Pull a model with <code>ollama pull qwen2.5-coder:7b</code>, ' +
        'then Test. <button class="btn sm ghost" type="button" data-copy="ollama pull qwen2.5-coder:7b">Copy command</button></p>'
      : "";
    return '<article class="card provider">' +
      '<div class="provider-head"><div class="avatar" aria-hidden="true">' + initial + "</div>" +
      '<div class="grow" style="flex:1;min-width:0"><h4>' + esc(p.displayName) + "</h4>" +
      '<div class="meta">' + esc(p.name) + " · priority " + p.priority +
      (p.baseURL ? " · " + esc(p.baseURL.replace(/^https?:\\/\\//, "")) : " · no base URL") + "</div></div></div>" +
      '<div class="btn-row" style="margin-top:11px">' + typeBadge(p) + keyBadge(p) +
      (p.routable ? '<span class="badge ok">Routable</span>' : '<span class="badge">Not routable</span>') + freeBadge(p) + "</div>" +
      usageLine(p.usage) +
      '<div class="status-line"><span class="dot ' + st.dot + '"></span>' + esc(st.label) + "</div>" +
      '<p class="status-detail">' + esc(st.detail) + "</p>" +
      (p.notes && p.kind !== "embedding" ? '<p class="status-detail dim">' + esc(p.notes) + "</p>" : "") + localHint +
      '<div class="model-pills">' + (models || '<span>No catalog models</span>') + "</div>" +
      '<div class="spacer"></div>' + connectBox +
      '<div class="btn-row">' + actions + "</div></article>";
  }).join("") + "</div>";
}

function setBusy(btn, busy, label) {
  if (!btn) return;
  if (busy) { btn.dataset.oldText = btn.textContent; btn.disabled = true; btn.textContent = label || "Working…"; }
  else { btn.disabled = false; if (btn.dataset.oldText) btn.textContent = btn.dataset.oldText; }
}
function testProvider(name, btn) {
  setBusy(btn, true, "Testing…");
  return api("/api/providers/" + encodeURIComponent(name) + "/test", { method: "POST" })
    .then(function (data) {
      toast(data.message + (data.latencyMs != null ? " (" + data.latencyMs + " ms)" : ""),
        data.healthy ? "ok" : "err");
      return loadStatus(false);
    })
    .catch(function (err) { toast(err.message, "err"); })
    .then(function () { setBusy(btn, false); });
}
document.addEventListener("click", function (e) {
  var copyBtn = e.target.closest("[data-copy]");
  if (copyBtn) { copyText(copyBtn.getAttribute("data-copy"), copyBtn); return; }
  var gotoBtn = e.target.closest("[data-goto]");
  if (gotoBtn) { showView(gotoBtn.getAttribute("data-goto")); return; }
  var retryBtn = e.target.closest("[data-retry]");
  if (retryBtn) {
    var v = retryBtn.getAttribute("data-retry");
    if (v === "overview" || v === "providers") loadStatus(true).catch(function () {});
    else if (v === "freetiers") loadFreeTiers();
    else if (v === "models") loadModels(false);
    else if (v === "combos") loadCombos();
    else if (v === "usage") loadUsage();
    else if (v === "activity") loadActivity();
    else if (v === "settings") loadSettings();
    return;
  }
  var btn = e.target.closest("[data-action]");
  if (!btn) return;
  var action = btn.getAttribute("data-action");
  var name = btn.getAttribute("data-name");
  if (action === "connect") {
    var box = $("connect-" + name);
    if (box) {
      box.classList.toggle("open");
      var input = $("key-" + name);
      if (box.classList.contains("open") && input) input.focus();
    }
  } else if (action === "cancel-connect") {
    var cbox = $("connect-" + name);
    if (cbox) cbox.classList.remove("open");
    var cinput = $("key-" + name);
    if (cinput) cinput.value = "";
  } else if (action === "save-key") {
    var keyInput = $("key-" + name);
    var key = keyInput ? keyInput.value.trim() : "";
    if (!key) { toast("Paste an API key first.", "err"); if (keyInput) keyInput.focus(); return; }
    setBusy(btn, true, "Saving…");
    api("/api/providers/" + encodeURIComponent(name) + "/key", { method: "POST", body: { key: key } })
      .then(function (data) {
        if (keyInput) keyInput.value = "";
        toast(data.message, "ok");
        (data.warnings || []).forEach(function (w) { toast(w, "err"); });
        return loadStatus(false).then(function () { return testProvider(name, null); });
      })
      .catch(function (err) { toast(err.message, "err"); })
      .then(function () { setBusy(btn, false); });
  } else if (action === "disconnect") {
    confirmModal({
      title: "Disconnect " + name + "?",
      body: "The stored API key for " + name + " will be deleted from this machine. " +
        "The provider will stop receiving traffic until you connect a key again.",
      confirmLabel: "Delete key", danger: true
    }).then(function (yes) {
      if (!yes) return;
      setBusy(btn, true, "Deleting…");
      api("/api/providers/" + encodeURIComponent(name) + "/key", { method: "DELETE" })
        .then(function (data) { toast(data.message, "ok"); return loadStatus(false); })
        .catch(function (err) { toast(err.message, "err"); })
        .then(function () { setBusy(btn, false); });
    });
  } else if (action === "test") {
    testProvider(name, btn);
  } else if (action === "models") {
    state.modelProvider = name;
    showView("models");
    if (state.models) renderModels();
  }
});
document.addEventListener("keydown", function (e) {
  if (e.key === "Enter" && e.target && e.target.id && e.target.id.indexOf("key-") === 0) {
    var name = e.target.id.slice(4);
    var btn = document.querySelector('[data-action="save-key"][data-name="' + name + '"]');
    if (btn) btn.click();
  }
});

function freeBadge(p) {
  if (!p.freeAccess || p.freeAccess === "unknown") return "";
  var cls = (p.freeAccess === "free" || p.freeAccess === "local") ? "badge free" : "badge";
  return '<span class="' + cls + '">' + esc(p.freeAccessLabel || p.freeAccess) + "</span>";
}
function usageLine(u) {
  if (!u || !u.requests) return '<p class="status-detail dim">Recorded usage: none yet on this machine.</p>';
  return '<p class="status-detail">Recorded usage: ' + fmtNum(u.requests) + " request(s) · " +
    fmtNum(u.inputTokens) + " in / " + fmtNum(u.outputTokens) + " out tok · est. " + fmtCost(u.costUsd) +
    (u.lastUsedAt ? " · last " + fmtDateTime(u.lastUsedAt) : "") + "</p>";
}

/* Free Tiers */
function loadFreeTiers() {
  return api("/api/free-tiers").then(function (data) {
    state.freeTiers = data;
    renderFreeTiers();
    return data;
  }).catch(function (err) {
    $("freetiers-body").innerHTML = errorBox(err.message, "freetiers");
  });
}
function renderFreeTiers() {
  var data = state.freeTiers;
  if (!data) return;
  var sum = data.summary;
  var html = '<div class="grid stats">' +
    statCard("Free-access providers", String(sum.catalogFree), "Local + free tier + free credits in the catalog") +
    statCard("Connected", sum.connected + " / " + sum.catalogFree, "Key stored/in environment, or local (no key)") +
    statCard("Healthy now", String(sum.healthy), "Live probe passed at last check") +
    statCard("Remaining quota", "Unknown", "Providers do not report it to Aether — shown honestly, never invented") +
    "</div>";
  var list = data.providers.filter(function (p) {
    return matchesQuery(p.name + " " + p.displayName + " " + (p.freeAccessLabel || ""));
  });
  if (!list.length) {
    html += '<div class="empty"><strong>No free providers match your search.</strong></div>';
  } else {
    html += '<div class="grid providers">' + list.map(function (p) {
      var st = providerStatus(p);
      var connected = p.keyConfigured || !p.requiresKey;
      return '<article class="card provider">' +
        '<div class="provider-head"><div class="avatar" aria-hidden="true">' +
        esc((p.displayName || p.name).charAt(0).toUpperCase()) + "</div>" +
        '<div class="grow" style="flex:1;min-width:0"><h4>' + esc(p.displayName) + "</h4>" +
        '<div class="meta">' + esc(p.name) + " · " + p.modelCount + " catalog model(s)</div></div></div>" +
        '<div class="btn-row" style="margin-top:11px">' + freeBadge(p) + keyBadge(p) +
        (connected ? '<span class="badge ok">Connected</span>' : '<span class="badge">Not connected</span>') +
        (p.routable ? '<span class="badge ok">Routable</span>' : "") + "</div>" +
        '<div class="status-line"><span class="dot ' + st.dot + '"></span>' + esc(st.label) + "</div>" +
        usageLine(p.usage) +
        '<p class="status-detail dim">Remaining quota: unknown (provider does not report it here). ' +
        "Free limits change — check the provider page.</p>" +
        '<div class="spacer"></div><div class="btn-row">' +
        (p.signupUrl ? '<a class="btn primary sm" href="' + esc(p.signupUrl) + '" target="_blank" rel="noopener noreferrer">Get free key ↗</a>' : "") +
        '<button class="btn sm" type="button" data-goto="providers">Connect / manage</button>' +
        '<button class="btn sm" type="button" data-action="test" data-name="' + esc(p.name) + '">Test</button>' +
        "</div></article>";
    }).join("") + "</div>";
  }
if (data.byProvider && data.byProvider.length) {
    var maxReq = Math.max.apply(null, data.byProvider.map(function (r) { return r.requests; }).concat([1]));
    html += '<div class="card" style="margin-top:16px"><h4>Usage by provider (recorded)</h4>' +
      '<p class="hint">Real recorded requests only. Remaining quota per provider is unknown — providers do not report it to Aether.</p>' +
      data.byProvider.map(function (r) {
        return '<div style="margin-bottom:12px"><strong>' + esc(r.provider) + "</strong> " +
          '<span class="mut small">' + fmtNum(r.requests) + " req · " + fmtNum(r.inputTokens) + " in / " +
          fmtNum(r.outputTokens) + " out tok · est. " + fmtCost(r.cost) + "</span>" +
          '<div class="bar"><i style="width:' + Math.max(2, Math.round(r.requests / maxReq * 100)) + '%"></i></div></div>';
      }).join("") + "</div>";
  }
  html += '<p class="mut small" style="margin-top:14px">' + esc(data.note) + "</p>";
  $("freetiers-body").innerHTML = html;
}

/* Models */
function loadModels(live) {
  $("models-body").innerHTML = loadingBox(live ? "Asking routable providers for live models…" : "Loading models…");
  return api("/api/models" + (live ? "?live=1" : "")).then(function (data) {
    state.models = data;
    renderModels();
    if (live) {
      toast(data.live ? "Live model lists loaded from routable providers."
        : ("Live lookup unavailable: " + (data.liveError || "showing catalog models")), data.live ? "ok" : "err");
    }
    return data;
  }).catch(function (err) {
    $("models-body").innerHTML = errorBox(err.message, "models");
  });
}
$("models-live").addEventListener("click", function () {
  var btn = this;
  setBusy(btn, true, "Refreshing…");
  loadModels(true).then(function () { setBusy(btn, false); });
});
$("model-provider-filter").addEventListener("change", function () {
  state.modelProvider = this.value;
  renderModels();
});
function renderModels() {
  var data = state.models;
  if (!data) return;
  var providers = Object.keys(data.byProvider).sort();
  var select = $("model-provider-filter");
  var current = state.modelProvider;
  select.innerHTML = '<option value="all">All providers</option>' + providers.map(function (p) {
    return '<option value="' + esc(p) + '"' + (p === current ? " selected" : "") + ">" + esc(p) + "</option>";
  }).join("");
  if (current !== "all" && providers.indexOf(current) === -1) state.modelProvider = "all";
  $("models-note").textContent = data.note + " Total listed: " + data.total + " (including auto).";
  var rows = data.models.filter(function (m) {
    if (state.modelProvider !== "all" && m.provider !== state.modelProvider) return false;
    return matchesQuery(m.id + " " + m.provider);
  });
  if (!rows.length) {
    $("models-body").innerHTML = '<div class="empty"><strong>No models match.</strong><br>Try a different provider or search.</div>';
    return;
  }
  $("models-body").innerHTML = '<div class="table-wrap"><table><thead><tr>' +
    "<th>Model</th><th>Provider</th><th>Source</th><th>Routable</th><th></th></tr></thead><tbody>" +
    rows.map(function (m) {
      return "<tr><td><code>" + esc(m.id) + "</code>" +
        (m.id === "auto" ? ' <span class="badge ok">Gateway picks</span>' : "") + "</td>" +
        "<td>" + esc(m.provider) + "</td>" +
        "<td>" + (m.source === "live" ? '<span class="badge ok">Live</span>' : '<span class="badge">Catalog</span>') + "</td>" +
        "<td>" + (m.routable ? '<span class="ok">Yes</span>' : '<span class="dim">No</span>') + "</td>" +
        '<td><button class="btn sm ghost" type="button" data-copy="' + esc(m.id) + '">Copy id</button></td></tr>';
    }).join("") + "</tbody></table></div>";
}

/* Combos */
function loadCombos() {
  return api("/api/combos").then(function (data) {
    state.combos = data;
    renderCombos();
    return data;
  }).catch(function (err) {
    $("combos-body").innerHTML = errorBox(err.message, "combos");
  });
}
function renderComboProviderChoices() {
  var s = state.status;
  if (!s) return;
  var box = $("combo-providers");
  var checked = {};
  box.querySelectorAll("input:checked").forEach(function (i) { checked[i.value] = true; });
  box.innerHTML = s.providers.filter(function (p) { return !p.isMock; }).map(function (p) {
    return '<label class="check-item"><input type="checkbox" value="' + esc(p.name) + '"' +
      (checked[p.name] ? " checked" : "") + "><span>" + esc(p.displayName) +
      ' <span class="dim small">' + esc(p.name) + "</span></span></label>";
  }).join("");
}
function renderCombos() {
  var data = state.combos;
  if (!data) return;
  var list = data.combos.filter(function (c) {
    return matchesQuery(c.name + " " + (c.description || "") + " " + c.providers.join(" "));
  });
  var html = "";
  if (data.active) {
    html += '<div class="card" style="margin-bottom:16px"><span class="badge ok">Active combo</span> ' +
      "<strong>" + esc(data.active) + "</strong> <span class=\\"mut\\">— gateway routing is limited to this combo's providers.</span>" +
      '<div class="btn-row"><button class="btn" type="button" data-combo-reset="1">Restore full catalog routing</button></div></div>';
  }
  if (!list.length) {
    html += '<div class="empty"><strong>No combos match.</strong><br>Create one below.</div>';
  } else {
    html += '<div class="grid cols2">' + list.map(function (c) {
      var isActive = data.active === c.name;
      return '<article class="card"><div class="provider-head"><div style="flex:1;min-width:0">' +
        "<h4>" + esc(c.name) + "</h4>" +
        '<div class="meta mut small">' + esc(c.description || "No description") + "</div></div>" +
        (isActive ? '<span class="badge ok">Active</span>' : "") +
        (c.default ? '<span class="badge">Built-in</span>' : "") + "</div>" +
        '<div class="btn-row" style="margin-top:9px"><span class="badge strategy">' + esc(c.strategy || "priority") + "</span>" +
        '<button class="btn sm ghost" type="button" data-copy="combo:' + esc(c.name) + '">Copy model id combo:' + esc(c.name) + "</button></div>" +
        '<p class="status-detail" style="margin-top:11px"><strong>Providers (' + c.providers.length + "):</strong> " +
        esc(c.providers.join(", ") || "none") + "</p>" +
        '<p class="status-detail"><strong>Models:</strong> ' + esc((c.models || []).join(", ") || "none") + "</p>" +
        '<div class="btn-row">' +
        '<button class="btn primary sm" type="button" data-combo-select="' + esc(c.name) + '"' +
        (isActive ? " disabled" : "") + ">" + (isActive ? "Selected" : "Select combo") + "</button>" +
        (c.default
          ? '<button class="btn sm" type="button" disabled title="Built-in combos cannot be deleted">Delete</button>'
          : '<button class="btn sm danger" type="button" data-combo-delete="' + esc(c.name) + '">Delete</button>') +
        "</div></article>";
    }).join("") + "</div>";
  }
  $("combos-body").innerHTML = html;
}
$("combos-body").addEventListener("click", function (e) {
  var resetBtn = e.target.closest("[data-combo-reset]");
  if (resetBtn) {
    setBusy(resetBtn, true, "Restoring…");
    api("/api/routing/reset", { method: "POST" })
      .then(function (data) {
        toast(data.message, "ok");
        return Promise.all([loadCombos(), loadStatus(false)]);
      })
      .catch(function (err) { toast(err.message, "err"); })
      .then(function () { setBusy(resetBtn, false); });
    return;
  }
  var selectBtn = e.target.closest("[data-combo-select]");
  var deleteBtn = e.target.closest("[data-combo-delete]");
  if (selectBtn) {
    var name = selectBtn.getAttribute("data-combo-select");
    confirmModal({
      title: "Select combo \\"" + name + "\\"?",
      body: "Gateway routing will be rebuilt from this combo's providers only. Providers outside the combo " +
        "stop receiving traffic until you restore full catalog routing or select another combo.",
      confirmLabel: "Select combo"
    }).then(function (yes) {
      if (!yes) return;
      setBusy(selectBtn, true, "Selecting…");
      api("/api/combos/" + encodeURIComponent(name) + "/select", { method: "POST" })
        .then(function (data) {
          toast(data.message, "ok");
          return Promise.all([loadCombos(), loadStatus(false)]);
        })
        .catch(function (err) { toast(err.message, "err"); })
        .then(function () { setBusy(selectBtn, false); });
    });
  } else if (deleteBtn) {
    var dname = deleteBtn.getAttribute("data-combo-delete");
    confirmModal({
      title: "Delete combo \\"" + dname + "\\"?",
      body: "The combo definition will be removed from ~/.aether/combos.json. Provider keys are not affected.",
      confirmLabel: "Delete combo", danger: true
    }).then(function (yes) {
      if (!yes) return;
      setBusy(deleteBtn, true, "Deleting…");
      api("/api/combos/" + encodeURIComponent(dname), { method: "DELETE" })
        .then(function (data) { toast(data.message, "ok"); return loadCombos(); })
        .catch(function (err) { toast(err.message, "err"); })
        .then(function () { setBusy(deleteBtn, false); });
    });
  }
});
$("combo-create").addEventListener("click", function () {
  var btn = this;
  var name = $("combo-name").value.trim();
  var description = $("combo-desc").value.trim();
  var providers = [];
  $("combo-providers").querySelectorAll("input:checked").forEach(function (i) { providers.push(i.value); });
  var models = $("combo-models").value.split(",").map(function (m) { return m.trim(); }).filter(Boolean);
  if (!name) { toast("Give the combo a name.", "err"); $("combo-name").focus(); return; }
  if (!providers.length) { toast("Pick at least one provider.", "err"); return; }
  setBusy(btn, true, "Creating…");
  api("/api/combos", { method: "POST", body: { name: name, description: description || undefined, providers: providers, models: models.length ? models : undefined, strategy: $("combo-strategy").value } })
    .then(function (data) {
      toast(data.message, "ok");
      $("combo-name").value = ""; $("combo-desc").value = ""; $("combo-models").value = "";
      $("combo-providers").querySelectorAll("input:checked").forEach(function (i) { i.checked = false; });
      return loadCombos();
    })
    .catch(function (err) { toast(err.message, "err"); })
    .then(function () { setBusy(btn, false); });
});

/* Usage */
function loadUsage() {
  return api("/api/usage").then(function (data) {
    state.usage = data;
    renderUsage();
    return data;
  }).catch(function (err) {
    $("usage-body").innerHTML = errorBox(err.message, "usage");
  });
}
function renderUsage() {
  var data = state.usage;
  if (!data) return;
  var t = data.totals;
  var html = '<div class="grid stats">' +
    statCard("Requests", fmtNum(t.requests), "Recorded gateway + CLI requests on this machine") +
    statCard("Input tokens", fmtNum(t.inputTokens), "Prompt tokens reported by providers") +
    statCard("Output tokens", fmtNum(t.outputTokens), "Completion tokens reported by providers") +
    statCard("Estimated cost", fmtCost(t.costUsd), "Built-in price estimate; free/local = $0. Not a provider bill.") +
    "</div>";
  var rows = data.records.filter(function (r) {
    return matchesQuery(r.provider + " " + r.model);
  });
  if (!data.records.length) {
    html += '<div class="empty"><strong>No usage recorded yet.</strong><br>' +
      "Send a chat through the gateway (Gateway / API → Test chat) or run the Aether CLI, and real " +
      "request/token counts will appear here. Nothing is estimated or backfilled." +
      '<div class="btn-row" style="justify-content:center"><button class="btn primary" type="button" data-goto="gateway">Send a test chat</button></div></div>';
  } else if (!rows.length) {
    html += '<div class="empty"><strong>No usage rows match your search.</strong></div>';
  } else {
    html += '<div class="table-wrap"><table><thead><tr><th>Provider</th><th>Model</th>' +
      "<th>Requests</th><th>Input tokens</th><th>Output tokens</th><th>Est. cost</th></tr></thead><tbody>" +
      rows.map(function (r) {
        return "<tr><td>" + esc(r.provider) + "</td><td><code>" + esc(r.model) + "</code></td>" +
          "<td>" + fmtNum(r.requests) + "</td><td>" + fmtNum(r.inputTokens) + "</td>" +
          "<td>" + fmtNum(r.outputTokens) + "</td><td>" + fmtCost(r.cost) + "</td></tr>";
      }).join("") + "</tbody></table></div>";
  }
  html += '<p class="mut small" style="margin-top:14px">' + esc(data.note) +
    " Streaming gateway requests are logged in Activity but not attributed here, because the stream does not report which provider answered.</p>";
  $("usage-body").innerHTML = html;
}

/* Gateway / API */
function codeBlock(title, code) {
  return '<div class="card" style="margin-top:16px"><h4>' + esc(title) + "</h4>" +
    "<pre>" + esc(code) + "</pre>" +
    '<button class="btn sm" type="button" data-copy="' + esc(code) + '">Copy example</button></div>';
}
function renderGateway() {
  var origin = location.origin;
  var endpoints = [
    ["GET", "/health", "Gateway health with consistent provider counts"],
    ["GET", "/v1/models", "OpenAI-style model list (routable providers + auto)"],
    ["POST", "/v1/chat/completions", "OpenAI Chat Completions (streaming supported)"],
    ["POST", "/v1/messages", "Anthropic Messages format (Claude Code)"],
    ["POST", "/v1/chat", "Aether native chat format"],
    ["GET", "/api/status", "Dashboard status: summary, providers, usage totals"],
    ["GET", "/api/providers", "All catalog providers with key/health state"],
    ["POST", "/api/providers/:name/key", "Save a provider API key (local only)"],
    ["DELETE", "/api/providers/:name/key", "Delete a stored provider key"],
    ["POST", "/api/providers/:name/test", "Live health test for one provider"],
    ["GET", "/api/models", "Catalog models (?live=1 asks routable providers)"],
    ["GET / POST / DELETE", "/api/combos", "List, create and delete combos; POST /api/combos/:name/select applies one"],
    ["POST", "/api/routing/reset", "Restore full catalog routing (undo combo selection)"],
    ["GET", "/api/usage", "Recorded requests, tokens and estimated cost"],
    ["GET", "/api/activity", "In-memory gateway event log"],
    ["GET", "/api/free-tiers", "Free-access providers + recorded usage (quota unknown)"],
    ["GET", "/api/tool-configs", "Copy-ready configs for Claude Code, Codex, Cursor, Cline, Continue, OpenCode, Aider"]
  ].filter(function (row) { return matchesQuery(row.join(" ")); });
  var openAiCurl = "curl " + origin + "/v1/chat/completions \\\\\\n" +
    '  -H "Content-Type: application/json" \\\\\\n' +
    "  -d '{\\"model\\":\\"auto\\",\\"messages\\":[{\\"role\\":\\"user\\",\\"content\\":\\"Hello from Aether\\"}]}'";
  var anthropicCurl = "curl " + origin + "/v1/messages \\\\\\n" +
    '  -H "Content-Type: application/json" \\\\\\n' +
    "  -d '{\\"model\\":\\"auto\\",\\"max_tokens\\":512,\\"messages\\":[{\\"role\\":\\"user\\",\\"content\\":\\"Hello from Aether\\"}]}'";
  var envSnippet = "# OpenAI-compatible tools\\n" +
    "OPENAI_BASE_URL=" + origin + "/v1\\n" +
    "OPENAI_API_KEY=not-needed-locally\\n" +
    "OPENAI_MODEL=auto\\n\\n" +
    "# Anthropic-compatible tools (Claude Code)\\n" +
    "ANTHROPIC_BASE_URL=" + origin + "\\n" +
    "ANTHROPIC_MODEL=auto";
  $("gateway-body").innerHTML =
    '<div class="grid cols2"><div class="card"><h4>Endpoints</h4>' +
    '<p class="hint">Base URL <code>' + esc(origin) + "</code>. Management endpoints under <code>/api</code> " +
    "only accept same-origin or non-browser requests, so other websites cannot manage your keys.</p>" +
    (endpoints.length
      ? '<div class="table-wrap" style="box-shadow:none"><table style="min-width:0"><thead><tr><th>Method</th><th>Path</th><th>Purpose</th></tr></thead><tbody>' +
        endpoints.map(function (row) {
          return "<tr><td><strong>" + esc(row[0]) + "</strong></td><td><code>" + esc(row[1]) +
            "</code></td><td class=\\"mut\\">" + esc(row[2]) + "</td></tr>";
        }).join("") + "</tbody></table></div>"
      : '<div class="empty">No endpoints match your search.</div>') +
    '</div><div class="card"><h4>How model <code>auto</code> works</h4>' +
    '<p class="hint">The gateway keeps a routing set of providers that can actually answer: local Ollama, ' +
    "the mock (only with AETHER_MOCK=1), and cloud providers with a key configured — or only the selected combo's providers.</p>" +
    '<p class="hint">For each request it tries providers in catalog priority order, skips any whose circuit breaker ' +
    "is open after repeated failures, and fails over to the next provider on error. A provider whose key is saved " +
    "but whose health probe fails is shown as unhealthy here and may still be tried, then failed over.</p>" +
    '<p class="hint">The <code>model</code> field is honored: <code>auto</code>, <code>auto/fast</code>, ' +
    "<code>auto/cheap</code>, <code>auto/free</code>, <code>auto/local</code>, <code>auto/balanced</code>, " +
    "any <code>combo:&lt;name&gt;</code> (runs that combo + strategy), or a real model id (routed to a provider that serves it).</p>" +
    '<p class="hint">Token compression: header <code>x-aether-compression: off|lite|standard|aggressive</code>. ' +
    "Opt-in response cache: header <code>x-aether-cache: 1</code> (60s, identical non-stream requests).</p>" +
    endpointRow("OpenAI base URL", origin + "/v1", "") +
    endpointRow("Anthropic base URL", origin, "") +
    endpointRow("Health check", origin + "/health", "") +
    "</div></div>" +
    codeBlock("OpenAI-compatible example", openAiCurl) +
    codeBlock("Anthropic-compatible example", anthropicCurl) +
    codeBlock("Tool environment variables", envSnippet) +
    '<div id="tool-configs"><div class="loading"><div class="spinner"></div>Loading tool configs…</div></div>';
  loadToolConfigs();
}
function loadToolConfigs() {
  var box = $("tool-configs");
  if (!box) return;
  var render = function (data) {
    if (!$("tool-configs")) return;
    $("tool-configs").innerHTML = '<div class="card" style="margin-top:16px"><h4>Connect your coding tool</h4>' +
      '<p class="hint">Copy-ready config per tool (same as <code>aether configure &lt;tool&gt;</code> in the CLI; ' +
      "add <code>--write</code> there to merge it into the tool config file with a backup).</p></div>" +
      data.tools.map(function (t) {
        return '<div class="card" style="margin-top:16px"><h4>' + esc(t.label) +
          (t.file ? ' <span class="dim small">' + esc(t.file) + "</span>" : "") + "</h4>" +
          "<pre>" + esc(t.content) + "</pre>" +
          '<p class="hint">' + esc(t.instructions) + "</p>" +
          '<button class="btn sm" type="button" data-copy="' + esc(t.content) + '">Copy config</button></div>';
      }).join("");
  };
  if (state.toolConfigs) { render(state.toolConfigs); return; }
  api("/api/tool-configs").then(function (data) {
    state.toolConfigs = data;
    render(data);
  }).catch(function (err) {
    if ($("tool-configs")) $("tool-configs").innerHTML = errorBox(err.message, "gateway");
  });
}
$("test-send").addEventListener("click", function () {
  var btn = this;
  var prompt = $("test-prompt").value.trim();
  if (!prompt) { toast("Write a prompt first.", "err"); return; }
  setBusy(btn, true, "Routing…");
  $("test-out").textContent = "Routing through the gateway…";
  var started = Date.now();
  api("/v1/chat/completions", {
    method: "POST",
    body: { model: "auto", messages: [{ role: "user", content: prompt }] }
  }).then(function (data) {
    var text = data.choices && data.choices[0] && data.choices[0].message
      ? data.choices[0].message.content : JSON.stringify(data, null, 2);
    var meta = data._aether ? "\\n\\n— answered by " + data._aether.provider +
      " · model " + data.model + " · " + (Date.now() - started) + " ms" : "";
    $("test-out").textContent = text + meta;
    toast("Test chat answered by " + (data._aether ? data._aether.provider : "the gateway") + ".", "ok");
    state.usage = null;
    loadStatus(false).catch(function () {});
  }).catch(function (err) {
    $("test-out").textContent = "Request failed: " + err.message;
    toast(err.message, "err");
  }).then(function () { setBusy(btn, false); });
});

/* Activity */
function loadActivity() {
  return api("/api/activity?limit=200").then(function (data) {
    state.activity = data;
    renderActivity();
    return data;
  }).catch(function (err) {
    $("activity-body").innerHTML = errorBox(err.message, "activity");
  });
}
$("activity-refresh").addEventListener("click", function () { loadActivity(); });
$("activity-type-filter").addEventListener("change", function () {
  state.activityType = this.value;
  renderActivity();
});
$("activity-clear").addEventListener("click", function () {
  confirmModal({
    title: "Clear activity log?",
    body: "The in-memory event list will be emptied. Usage records and provider keys are not affected.",
    confirmLabel: "Clear log", danger: true
  }).then(function (yes) {
    if (!yes) return;
    api("/api/activity", { method: "DELETE" })
      .then(function (data) { toast(data.message, "ok"); return loadActivity(); })
      .catch(function (err) { toast(err.message, "err"); });
  });
});
function renderActivity() {
  var data = state.activity;
  if (!data) return;
  var rows = data.entries.filter(function (entry) {
    if (state.activityType !== "all" && entry.type.indexOf(state.activityType) !== 0) return false;
    return matchesQuery(entry.type + " " + entry.message + " " + (entry.provider || "") + " " + (entry.model || ""));
  });
  if (!rows.length) {
    $("activity-body").innerHTML = '<div class="empty"><strong>No activity matches.</strong><br>' +
      esc(data.note) + "</div>";
    return;
  }
  $("activity-body").innerHTML = '<div class="table-wrap"><table><thead><tr>' +
    "<th>Time</th><th>Event</th><th>Result</th><th>Provider / model</th><th>Latency</th><th>Detail</th></tr></thead><tbody>" +
    rows.map(function (entry) {
      return "<tr><td class=\\"mut\\">" + esc(fmtDateTime(entry.ts)) + "</td>" +
        "<td><code>" + esc(entry.type) + "</code></td>" +
        "<td>" + (entry.ok ? '<span class="ok">OK</span>' : '<span class="bad">Failed</span>') + "</td>" +
        "<td>" + esc([entry.provider, entry.model].filter(Boolean).join(" · ") || "—") + "</td>" +
        "<td>" + (entry.latencyMs != null ? entry.latencyMs + " ms" : "—") + "</td>" +
        '<td class="mut">' + esc(entry.message) + "</td></tr>";
    }).join("") + "</tbody></table></div>" +
    '<p class="mut small" style="margin-top:12px">' + esc(data.note) + " Showing " + rows.length +
    " of " + data.total + " entries.</p>";
}

/* Settings */
function loadSettings() {
  return api("/api/settings").then(function (data) {
    state.settings = data;
    renderSettings();
    return data;
  }).catch(function (err) {
    $("settings-body").innerHTML = errorBox(err.message, "settings");
  });
}
function renderSettings() {
  var data = state.settings;
  if (!data) return;
  var paths = data.paths;
  var pathRows = [
    ["Config directory", paths.configDir], ["Stored API keys", paths.keys],
    ["Combos", paths.combos], ["Usage records", paths.cost],
    ["CLI config", paths.config], ["CLI settings", paths.settings]
  ].filter(function (row) { return matchesQuery(row.join(" ")); });
  $("settings-body").innerHTML =
    '<div class="grid cols2"><div class="card"><h4>Local state</h4>' +
    '<p class="hint">Everything Aether stores lives under your home directory. Key values are never displayed in this dashboard.</p>' +
    (pathRows.length ? pathRows.map(function (row) { return endpointRow(row[0], row[1], ""); }).join("")
      : '<div class="empty">No paths match your search.</div>') +
    '<dl class="kv" style="margin-top:14px">' +
    "<dt>Gateway version</dt><dd>" + esc(data.version || "unknown") + "</dd>" +
    "<dt>Mock mode</dt><dd>" + (data.mock ? '<span class="warn">On (AETHER_MOCK=1)</span>' : "Off") + "</dd>" +
    "<dt>Active combo</dt><dd>" + esc(data.activeCombo || "none (full catalog routing)") + "</dd>" +
    "<dt>Active model</dt><dd>" + esc(data.activeModel || "auto (priority + health)") + "</dd>" +
    "<dt>CLI active provider</dt><dd>" + esc(data.activeProvider || "not set in config.json") + "</dd>" +
    "</dl>" +
    '<div class="btn-row"><button class="btn" type="button" id="reset-health">Reset health &amp; circuit breakers</button></div></div>' +
    '<div class="card"><h4>CLI default model</h4>' +
    '<p class="hint">' + esc(data.note) + "</p>" +
    '<label class="field" for="default-model">Default model (stored in config.json)</label>' +
    '<input type="text" id="default-model" value="' + esc(data.defaultModel || "") +
    '" placeholder="e.g. qwen2.5-coder:7b" maxlength="200">' +
    '<div class="btn-row"><button class="btn primary" type="button" id="save-default-model">Save default model</button></div>' +
    '<p class="mut small">Current value: <code>' + esc(data.defaultModel || "not set — CLI built-in default applies") + "</code></p></div></div>" +
    '<div class="card danger-zone" style="margin-top:16px"><h4>Danger zone</h4>' +
    '<p class="hint">Delete every stored provider API key from this machine. Keys provided through environment ' +
    "variables cannot be deleted here and will be reported back. Providers will need to be reconnected afterwards.</p>" +
    '<button class="btn danger" type="button" id="clear-keys">Clear all stored keys…</button></div>';
  $("reset-health").addEventListener("click", function () {
    var btn = this;
    setBusy(btn, true, "Resetting…");
    api("/reset-health", { method: "POST" })
      .then(function (res) { toast(res.message + ". Providers will be re-probed.", "ok"); return loadStatus(true); })
      .catch(function (err) { toast(err.message, "err"); })
      .then(function () { setBusy(btn, false); });
  });
  $("save-default-model").addEventListener("click", function () {
    var btn = this;
    var value = $("default-model").value.trim();
    if (!value) { toast("Enter a model name first.", "err"); return; }
    setBusy(btn, true, "Saving…");
    api("/api/settings", { method: "POST", body: { defaultModel: value } })
      .then(function (res) { toast(res.message, "ok"); return loadSettings(); })
      .catch(function (err) { toast(err.message, "err"); })
      .then(function () { setBusy(btn, false); });
  });
  $("clear-keys").addEventListener("click", function () {
    confirmModal({
      title: "Clear all stored keys?",
      body: "Every stored provider API key will be deleted from ~/.aether/keys.json. " +
        "Environment-variable keys stay active and will be listed. This cannot be undone.",
      confirmLabel: "Clear all stored keys", danger: true, requireText: "CLEAR"
    }).then(function (yes) {
      if (!yes) return;
      api("/api/keys/clear", { method: "POST", body: { confirm: "CLEAR" } })
        .then(function (res) {
          toast(res.message, "ok");
          return Promise.all([loadStatus(false), loadSettings()]);
        })
        .catch(function (err) { toast(err.message, "err"); });
    });
  });
}

/* Init */
renderProviderChips();
renderGateway();
showView(location.hash.replace("#/", "") || "overview");
loadStatus(false).catch(function () { /* error state already rendered */ });
</script>
</body></html>`;
