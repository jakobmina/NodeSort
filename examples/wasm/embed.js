// Incrusta un .wasm en base64 en la página del motor, en el elemento
// <script type="application/wasm-base64" id="nodesort-wasm">…</script>.
// Uso: node embed.js <nodesort.wasm> <index.html>
// SPDX-License-Identifier: MIT
'use strict';
const fs = require('fs');

const [wasmFile, pageFile] = process.argv.slice(2);
if (!wasmFile || !pageFile) {
  console.error('uso: node embed.js <nodesort.wasm> <index.html>');
  process.exit(2);
}

const bytes = fs.readFileSync(wasmFile);
if (bytes.length < 8 || bytes.readUInt32LE(0) !== 0x6d736100) {
  console.error(`${wasmFile} no es un módulo WebAssembly`);
  process.exit(1);
}

const b64 = bytes.toString('base64').replace(/.{76}/g, '$&\n');
const open = '<script type="application/wasm-base64" id="nodesort-wasm">';
const re = new RegExp(`${open.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}[\\s\\S]*?</script>`);
const html = fs.readFileSync(pageFile, 'utf8');
if (!re.test(html)) {
  console.error(`falta el elemento ${open} en ${pageFile}`);
  process.exit(1);
}
fs.writeFileSync(pageFile, html.replace(re, () => `${open}\n${b64}\n</script>`));
console.log(`embebidos ${bytes.length} bytes (${b64.length} caracteres base64) en ${pageFile}`);
