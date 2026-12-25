// Carga el núcleo del motor (sin DOM) y el WASM de nodesort desde la misma página que se publica.
// Así las pruebas ejecutan exactamente el código y el binario que ve el usuario.
// SPDX-License-Identifier: MIT
'use strict';
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const crypto = require('crypto');

const DEFAULT_PAGE = path.join(__dirname, '..', '..', 'docs', 'motor', 'index.html');

function readPage(file) {
  const html = fs.readFileSync(file || DEFAULT_PAGE, 'utf8');
  const start = html.indexOf('// ===== Núcleo');
  if (start < 0) throw new Error('no se encuentra el núcleo del motor en la página');
  const end = html.indexOf('</script>', start);
  const core = html.slice(start, end);
  const m = /<script type="application\/wasm-base64" id="nodesort-wasm">\s*([A-Za-z0-9+/=\s]+?)\s*<\/script>/.exec(html);
  const wasmBytes = m ? Buffer.from(m[1].replace(/\s+/g, ''), 'base64') : null;
  return { core, wasmBytes };
}

// Ejecuta el núcleo en un contexto aislado y devuelve su API (module.exports).
function loadCore(file) {
  const { core, wasmBytes } = readPage(file);
  const sandbox = { module: { exports: {} }, console };
  vm.createContext(sandbox);
  vm.runInContext(core, sandbox, { filename: 'motor-core.js' });
  return { C: sandbox.module.exports, wasmBytes };
}

// Instancia nodesort.wasm embebido (exports: malloc, free, memory, nodesort_wasm_kv_u64).
function instantiateWasm(wasmBytes) {
  const mod = new WebAssembly.Module(wasmBytes);
  return new WebAssembly.Instance(mod, {}).exports;
}

function sha256hex(buf) { return crypto.createHash('sha256').update(buf).digest('hex'); }

// Huella del estado de G3 igual que el registro de la página (x, y, vx, vy, m de las partículas).
function g3Fingerprint(sim) {
  const S = sim.part, parts = ['x', 'y', 'vx', 'vy', 'm'].map((k) => Buffer.from(S[k].buffer, S[k].byteOffset, S.n * 8));
  return sha256hex(Buffer.concat(parts));
}

module.exports = { readPage, loadCore, instantiateWasm, g3Fingerprint, sha256hex, DEFAULT_PAGE };
