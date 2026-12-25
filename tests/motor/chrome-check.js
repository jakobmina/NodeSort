// Comprobación manual en Chrome headless: abre la página, ejecuta el procedimiento de la huella
// (G₃ por defecto, semilla 42, pausa, reinicia, +100 cinco veces, registra) y lee los invariantes
// y las medidas de r½ que muestra la propia página.
// Uso: node tests/motor/chrome-check.js [ruta/a/index.html] [chrome]
// Requiere Chrome/Chromium instalado (por defecto google-chrome). Node 22 (WebSocket global).
// SPDX-License-Identifier: MIT
'use strict';
const { spawn } = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { DEFAULT_PAGE } = require('./lib');

const file = path.resolve(process.argv[2] || DEFAULT_PAGE);
const chrome = process.argv[3] || 'google-chrome';
const PORT = 9333 + Math.floor(Math.random() * 500);
const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'motor-chrome-'));

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function cdpConnect() {
  let targets = null;
  for (let i = 0; i < 100 && !targets; i++) {
    try { targets = await (await fetch(`http://127.0.0.1:${PORT}/json/list`)).json(); } catch { await sleep(100); }
  }
  const page = targets.find((t) => t.type === 'page');
  const ws = new WebSocket(page.webSocketDebuggerUrl);
  await new Promise((res, rej) => { ws.onopen = res; ws.onerror = rej; });
  let id = 0; const pending = new Map();
  ws.onmessage = (ev) => { const m = JSON.parse(ev.data); if (m.id && pending.has(m.id)) { pending.get(m.id)(m); pending.delete(m.id); } };
  const send = (method, params = {}) => new Promise((res) => { const i = ++id; pending.set(i, res); ws.send(JSON.stringify({ id: i, method, params })); });
  const evaluate = async (expression) => {
    const r = await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true });
    if (r.result.exceptionDetails) throw new Error(r.result.exceptionDetails.exception?.description || 'excepción en la página');
    return r.result.result.value;
  };
  return { ws, send, evaluate };
}

async function waitFor(cdp, expr, ms = 120000) {
  const t0 = Date.now();
  while (Date.now() - t0 < ms) { if (await cdp.evaluate(expr)) return; await sleep(200); }
  throw new Error('tiempo agotado esperando: ' + expr);
}

// Procedimiento de la huella. Devuelve el SHA-256 del estado y el texto de los invariantes.
async function scenario(cdp, label) {
  await cdp.evaluate(`(() => { const g = document.getElementById('gmode'); g.value = '3'; g.dispatchEvent(new Event('change')); })()`);
  await cdp.evaluate(`document.getElementById('pauseBtn').click()`);
  await cdp.evaluate(`document.getElementById('resetBtn').click()`);
  for (let i = 0; i < 5; i++) await cdp.evaluate(`document.getElementById('s100').click()`);
  const info = await cdp.evaluate(`({ t: document.getElementById('oT').textContent, ly: document.getElementById('lyTxt').textContent,
    rs: document.getElementById('rsInfo')?.textContent ?? null })`);
  await cdp.evaluate(`document.getElementById('regBtn').click()`);
  await waitFor(cdp, `document.getElementById('regOut').textContent.includes('state_sha256')`);
  const rec = JSON.parse(await cdp.evaluate(`document.getElementById('regOut').textContent.split('\\n')[0]`));
  return { label, t: rec.content.t, sha: rec.content.state_sha256.slice(0, 12), check: rec.content.check, observables: rec.content.observables, info };
}

(async () => {
  const proc = spawn(chrome, ['--headless=new', '--no-sandbox', '--disable-gpu', `--remote-debugging-port=${PORT}`,
    `--user-data-dir=${profile}`, '--window-size=1400,1000', 'about:blank'], { stdio: 'ignore' });
  let code = 0;
  try {
    const cdp = await cdpConnect();
    await cdp.send('Page.enable');
    await cdp.send('Runtime.enable');
    await cdp.send('Page.navigate', { url: 'file://' + file });
    await waitFor(cdp, `!!document.getElementById('regBtn')`, 60000);
    const hasNs = await cdp.evaluate(`!!document.getElementById('tRs')`);
    const results = [];
    if (hasNs) {
      await waitFor(cdp, `!document.getElementById('tRs').disabled || document.getElementById('tRs').title.includes('no cargó') || document.getElementById('tRs').title.includes('WebAssembly')`, 30000);
      const ready = await cdp.evaluate(`!document.getElementById('tRs').disabled`);
      if (!ready) console.log('aviso: nodesort no cargó en Chrome; la prueba usa Array.sort');
      // Array.sort primero (interruptor apagado) y luego nodesort (interruptor encendido), mismo procedimiento.
      if (await cdp.evaluate(`document.getElementById('tRs').getAttribute('aria-pressed') === 'true'`)) await cdp.evaluate(`document.getElementById('tRs').click()`);
      results.push(await scenario(cdp, 'Array.sort'));
      if (ready) {
        await cdp.evaluate(`document.getElementById('tRs').click()`);
        results.push(await scenario(cdp, 'nodesort (WASM)'));
        await cdp.evaluate(`document.getElementById('tRs').click()`);
      }
      await cdp.evaluate(`document.getElementById('rsMeasure').click()`);
      await sleep(200);
      results.push({ label: 'medición', rs: await cdp.evaluate(`document.getElementById('rsInfo').textContent`) });
    } else {
      results.push(await scenario(cdp, 'página original'));
    }
    for (const r of results) console.log(JSON.stringify(r, null, 1));
    const shas = results.filter((r) => r.sha).map((r) => r.sha);
    if (shas.length > 1 && new Set(shas).size !== 1) { console.log('FAIL: las huellas difieren entre backends'); code = 1; }
    else console.log(`huella del estado (t = ${results[0].t}): ${shas[0]}…`);
    cdp.ws.close();
  } catch (e) {
    console.error('error:', e.message); code = 1;
  } finally {
    proc.kill('SIGKILL');
    try { fs.rmSync(profile, { recursive: true, force: true }); } catch {}
  }
  process.exit(code);
})();
