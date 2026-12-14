// Aether dashboard: one local page to connect providers, see health/models,
// test chat, and copy the endpoint into any CLI tool. Original Aether UI.
export const DASHBOARD_HTML = `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Aether — All models. One endpoint. Your CLI in front.</title>
<style>
:root{--bg:#07060d;--glass:rgba(255,255,255,.055);--line:rgba(255,255,255,.13);--ink:#f6f3ff;--mut:#b8b1cc;--grad:linear-gradient(92deg,#ff7a18,#ff2e88 52%,#8b3dff)}
*{box-sizing:border-box}body{margin:0;background:radial-gradient(900px 500px at 85% -10%,rgba(139,61,255,.28),transparent 60%),radial-gradient(800px 500px at -10% 20%,rgba(255,46,136,.16),transparent 60%),var(--bg);color:var(--ink);font-family:Inter,system-ui,sans-serif}
.wrap{width:min(1180px,100% - 36px);margin:auto;padding:34px 0 60px}
h1{font-size:clamp(2rem,5vw,3.4rem);margin:8px 0}.grad{background:var(--grad);-webkit-background-clip:text;background-clip:text;color:transparent}
.sub{color:var(--mut);max-width:44rem}.grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(250px,1fr));gap:16px;margin-top:22px}
.card{background:var(--glass);border:1px solid var(--line);border-radius:20px;padding:18px;backdrop-filter:blur(12px)}
.card h3{margin:0 0 6px}.mut{color:var(--mut);font-size:.9rem}.ok{color:#3ddc97}.bad{color:#ff7a7a}.dot{display:inline-block;width:9px;height:9px;border-radius:50%;background:#666;margin-right:7px}.dot.on{background:#3ddc97;box-shadow:0 0 10px #3ddc97}
input,select,textarea{width:100%;background:rgba(0,0,0,.35);border:1px solid var(--line);border-radius:12px;color:var(--ink);padding:11px;margin:8px 0}
button{background:var(--grad);border:0;color:#fff;font-weight:800;border-radius:12px;padding:11px 16px;cursor:pointer}
code{background:rgba(0,0,0,.4);padding:2px 7px;border-radius:7px;word-break:break-all}pre{white-space:pre-wrap;background:rgba(0,0,0,.35);border-radius:14px;padding:14px;min-height:70px}
.pill{display:inline-block;border:1px solid var(--line);border-radius:999px;padding:5px 11px;margin:3px;font-size:.82rem;color:var(--mut)}
</style></head><body><div class="wrap">
<div class="pill">AETHER GATEWAY</div>
<h1>All models connected.<br><span class="grad">Your CLI in front.</span></h1>
<p class="sub">Connect Ollama and free/paid API providers once. Aether routes every request with automatic failover and circuit breakers. Point Aether CLI — or Claude Code, Codex, Cursor, Cline, OpenCode — at one local endpoint.</p>
<p>Endpoint: <code id="endpoint"></code> &nbsp; Model: <code>auto</code></p>
<div class="grid">
<section class="card"><h3>Providers</h3><div id="providers" class="mut">Loading…</div></section>
<section class="card"><h3>Connect center — one Gmail, every free provider</h3>
<p class="mut">Providers do not allow one app to log your Gmail into other services for you (each needs your own consent on its official page). Aether makes it one-click: open the official free-key page, sign in with your Gmail there, paste the key once here — connected forever, auto-failover included.</p>
<div id="signup"></div>
<select id="provider"></select>
<input id="key" type="password" placeholder="Paste API key (stored only on this machine)">
<button id="connect">Connect</button><p class="mut" id="connectMsg">Ollama needs no key: <code>ollama pull qwen2.5-coder:7b</code></p></section>
<section class="card"><h3>Test chat</h3>
<textarea id="prompt" rows="3">Hello from Aether</textarea>
<button id="send">Send via auto route</button><pre id="out">Reply appears here.</pre></section>
<section class="card"><h3>Use in your tools</h3>
<p class="mut">OpenAI-compatible base URL</p><code id="baseurl"></code>
<p class="mut">Anthropic-compatible (Claude Code)</p><code id="anthropic"></code>
<p class="mut">Aether CLI</p><code>aether "explain this repo"</code>
<p class="mut">Tiers: local/free first, then connected providers by priority. A failed or exhausted provider fails over automatically.</p></section>
</div>
<section class="card" style="margin-top:16px"><h3>Models</h3><div id="models" class="mut">Loading…</div></section>
</div>
<script>
const $=id=>document.getElementById(id);
$('endpoint').textContent=location.origin+'/v1';$('baseurl').textContent=location.origin+'/v1';$('anthropic').textContent=location.origin;
async function load(){
 const s=await (await fetch('/api/status')).json();
 $('providers').innerHTML=s.providers.map(p=>'<p><span class="dot '+(p.healthy?'on':'')+'"></span><b>'+p.name+'</b> <span class="'+(p.healthy?'ok':'bad')+'">'+(p.healthy?'healthy':(p.connected?'connected':'not connected'))+'</span><br><span class="mut">'+p.models.slice(0,3).join(', ')+'</span></p>').join('');
 $('provider').innerHTML=s.catalog.map(p=>'<option value="'+p.name+'">'+p.name+(p.connected?' ✓':'')+'</option>').join('');
 $('models').innerHTML=s.models.map(m=>'<span class="pill">'+m+'</span>').join('')||'No models yet — connect a provider.';
}
$('connect').onclick=async()=>{
 const r=await fetch('/api/connect',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({provider:$('provider').value,key:$('key').value})});
 const d=await r.json();$('connectMsg').textContent=d.message||d.error;$('key').value='';load();
};
$('send').onclick=async()=>{
 $('out').textContent='Routing…';
 const r=await fetch('/v1/chat/completions',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({model:'auto',messages:[{role:'user',content:$('prompt').value}]})});
 const d=await r.json();$('out').textContent=d.choices?.[0]?.message?.content||JSON.stringify(d,null,2);
};
fetch('/api/catalog').then(r=>r.json()).then(c=>{
 $('signup').innerHTML=c.providers.filter(p=>p.signup).map(p=>'<p><a href="'+p.signup+'" target="_blank" rel="noopener"><button type="button">Get free key: '+p.name+'</button></a></p>').join('');
});
load();
</script></body></html>`;
