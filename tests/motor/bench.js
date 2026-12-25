// Medidas del motor en Node: coste de un paso G₃ y de r½ con cada backend de ordenación.
// Uso: node tests/motor/bench.js [ruta/a/index.html] [pasos]
// SPDX-License-Identifier: MIT
'use strict';
const { loadCore, instantiateWasm, g3Fingerprint } = require('./lib');

const args = process.argv.slice(2);
const file = args.find((a) => !a.startsWith('--') && !/^\d+$/.test(a));
const steps = +(args.find((a) => /^\d+$/.test(a)) || 500);
const { C, wasmBytes } = loadCore(file);
const { createSim, step, g3stats, RSORT, useWasmRadiusSort } = C;
if (wasmBytes) useWasmRadiusSort(instantiateWasm(wasmBytes));

const timeMs = (f, reps) => { const t0 = performance.now(); for (let i = 0; i < reps; i++) f(); return (performance.now() - t0) / reps; };

// 1. Paso G₃ completo (incluye Poisson, exclusión y salto de rana), como en la página.
const sim = createSim(42, 3); sim.useK = true; sim.useNu = false; sim.omega = 0;
const stepMs = timeMs(() => step(sim, false, true), steps);
const n = sim.part.n;
const fp = g3Fingerprint(sim);

// 2. r½ con cada backend, mismo estado (g3stats no lo modifica).
const rows = [];
for (const useWasm of [false, true]) {
  if (useWasm && !RSORT.wasm) continue;
  RSORT.useWasm = useWasm;
  g3stats(sim, true); // calentamiento
  rows.push({ backend: RSORT.name, rhMs: timeMs(() => g3stats(sim, true), 200) });
}
RSORT.useWasm = !!wasmBytes;

console.log(`G₃ por defecto, semilla 42, t = ${sim.t}, n = ${n} partículas (Node ${process.version})`);
console.log(`| Medida | Valor |`);
console.log(`|---|---|`);
console.log(`| Paso G₃ completo (media de ${steps}) | ${stepMs.toFixed(2)} ms |`);
for (const r of rows) console.log(`| r½ con ${r.backend} (g3stats, media de 200) | ${r.rhMs.toFixed(3)} ms |`);
console.log(`| Huella del estado (sha256, 12 hex) | ${fp.slice(0, 12)} |`);
