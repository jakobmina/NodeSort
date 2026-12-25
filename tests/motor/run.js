// Pruebas del Motor de Reacción–Sedimentación en Node: invariantes de la página y equivalencia de
// la ordenación de r½ entre nodesort (WASM) y Array.sort.
// Uso: node tests/motor/run.js [ruta/a/index.html] [--quick]
// SPDX-License-Identifier: MIT
'use strict';
const { loadCore, instantiateWasm, g3Fingerprint } = require('./lib');

const args = process.argv.slice(2);
const QUICK = args.includes('--quick');
const file = args.find((a) => !a.startsWith('--'));
const { C, wasmBytes } = loadCore(file);
const { P, createSim, step, energy, g3stats, observables, RSORT, sortArray, useWasmRadiusSort } = C;

let failures = 0;
const results = [];
function check(name, ok, detail) {
  results.push({ name, ok, detail });
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? ` — ${detail}` : ''}`);
  if (!ok) failures++;
}

if (!wasmBytes) { check('nodesort.wasm embebido en la página', false, 'falta <script type="application/wasm-base64">'); }
else {
  const exp = instantiateWasm(wasmBytes);
  useWasmRadiusSort(exp);
}
check('backend de r½ activo', RSORT.name === (wasmBytes ? 'nodesort (WASM)' : 'Array.sort'), RSORT.name);

// ---- 1. Ordenación: nodesort (WASM) frente a referencia, con claves como las de r² ----
{
  let seed = 12345; const rnd = () => ((seed = (seed * 1103515245 + 12345) >>> 0) / 4294967296);
  const sizes = [0, 1, 2, 63, 64, 65, 1000, 2898, 70000];
  let ok = true, worst = '';
  for (const n of sizes) {
    for (const mode of ['random', 'dups', 'sorted']) {
      const key = new Float64Array(n), w = new Float64Array(n);
      for (let j = 0; j < n; j++) {
        key[j] = mode === 'dups' ? Math.floor(rnd() * 5) : mode === 'sorted' ? j * 0.5 : rnd() * 400;
        w[j] = rnd() + 0.001 * j;
      }
      // Referencia: Array.sort estable sobre los mismos datos.
      const k1 = Float64Array.from(key), w1 = Float64Array.from(w);
      sortArray(k1, w1, n);
      const k2 = Float64Array.from(key), w2 = Float64Array.from(w);
      RSORT.sort(k2, w2, n); // con WASM, nodesort; sin WASM, Array.sort (la prueba de la línea siguiente lo marca)
      for (let j = 0; j < n; j++) {
        if (!Object.is(k1[j], k2[j]) || !Object.is(w1[j], w2[j])) { ok = false; worst = `n=${n} ${mode} j=${j}`; break; }
      }
      if (!ok) break;
    }
    if (!ok) break;
  }
  check('nodesort ordena igual que Array.sort (bit a bit, claves con empates)', ok, ok ? `tamaños ${sizes.join(',')}` : worst);
}

// ---- 2. r½ idéntico con los dos backends a lo largo de una corrida G3 ----
{
  const run = (useWasm) => {
    const sim = createSim(42, 3); sim.useK = true; sim.useNu = false; sim.omega = 0;
    RSORT.useWasm = useWasm;
    const rh = [];
    for (let t = 1; t <= (QUICK ? 200 : 500); t++) { step(sim, false, true); if (t % 25 === 0) rh.push(g3stats(sim, true).rh); }
    return rh;
  };
  const a = run(false);
  const b = run(true);
  RSORT.useWasm = !!wasmBytes;
  const same = a.length === b.length && a.every((v, i) => Object.is(v, b[i]));
  check('r½ bit a bit igual con ambos backends (corrida G₃)', same, `${a.length} muestras, último r½ = ${a[a.length - 1].toFixed(6)}`);
}

// ---- 3. Masa conservada (G₃): Σ m de las partículas fija ----
{
  const sim = createSim(42, 3); sim.useK = true; sim.useNu = false; sim.omega = 0;
  const m0 = sim.part.m.reduce((a, b) => a + b, 0);
  let dmax = 0;
  const T = QUICK ? 300 : 1000;
  for (let t = 0; t < T; t++) { step(sim, false, true); const m = sim.part.m.reduce((a, b) => a + b, 0); dmax = Math.max(dmax, Math.abs(m - m0) / m0); }
  check('G₃: masa de las partículas conservada', dmax === 0, `|ΔM|/M₀ máx ${dmax.toExponential(2)} en ${T} pasos`);
}

// ---- 4. G₃ sin fricción: |ΔH|/|H₀| < 0.02 % en 2000 pasos ----
{
  const sim = createSim(42, 3); sim.useK = true; sim.useNu = false; sim.omega = 0;
  const H0 = g3stats(sim, false).H;
  let dmax = 0;
  const T = QUICK ? 500 : 2000;
  for (let t = 0; t < T; t++) { step(sim, false, true); dmax = Math.max(dmax, Math.abs(g3stats(sim, false).H - H0) / Math.abs(H0)); }
  check('G₃ sin fricción: |ΔH|/|H₀| < 0.02 %', dmax < 2e-4, `máx ${(dmax * 100).toFixed(4)} % en ${T} pasos`);
}

// ---- 5. G₃ con fricción: H nunca sube ----
{
  const sim = createSim(42, 3); sim.useK = true; sim.useNu = true; sim.omega = 0;
  let before = g3stats(sim, false).H, ups = 0;
  const T = QUICK ? 500 : 4000;
  for (let t = 0; t < T; t++) {
    step(sim, false, true);
    const H = g3stats(sim, false).H;
    if (H > before + 1e-9 * Math.abs(before)) ups++;
    before = H;
  }
  check('G₃ con fricción: H no sube', ups === 0, `${ups} subidas en ${T} pasos`);
}

// ---- 6. Lyapunov G₀–G₂ con L apagada: la energía potencial no sube ----
for (const gmode of [0, 1, 2]) {
  const sim = createSim(42, gmode);
  let ups = 0;
  const T = QUICK ? 300 : 2000;
  for (let t = 0; t < T; t++) {
    const e0 = energy(sim);
    step(sim, false, true);
    const e1 = energy(sim);
    if (e1 > e0 + 1e-9 * Math.abs(e0)) ups++;
  }
  check(`Lyapunov G${'₀₁₂'[gmode]} con L apagada: sin subidas`, ups === 0, `${ups} subidas en ${T} pasos`);
}

// ---- 7. G₁ y G₂ son permutaciones: Σu se conserva (con L apagada) ----
{
  for (const gmode of [1, 2]) {
    const sim = createSim(42, gmode);
    const M0 = observables(sim).M;
    for (let t = 0; t < (QUICK ? 200 : 1000); t++) step(sim, false, true);
    const M1 = observables(sim).M;
    check(`G${'₁₂'[gmode - 1]} conserva Σu (permutación)`, Math.abs(M1 - M0) / M0 < 1e-9, `|ΔM|/M₀ = ${(Math.abs(M1 - M0) / M0).toExponential(2)}`);
  }
}

// ---- 8. Predicción de G₃ con exclusión y fricción: r½ ≈ 12.3 ----
if (!QUICK) {
  const sim = createSim(42, 3); sim.useK = true; sim.useNu = true; sim.omega = 0;
  // Converge hacia 11.85 hacia el paso 3000; la predicción de la página es 12.33 con un 5 % de margen.
  for (let t = 0; t < 4000; t++) step(sim, false, true);
  const rh = g3stats(sim, true).rh;
  check('G₃ con exclusión y fricción: r½ ≈ 12.3 (polítropo n = 1), ±5 %', Math.abs(rh / 12.33 - 1) < 0.05, `r½ = ${rh.toFixed(2)} tras 4000 pasos (predicción 12.33)`);
}

console.log(`\n${results.length - failures}/${results.length} pruebas correctas${QUICK ? ' (modo rápido)' : ''}.`);
if (failures) process.exit(1);
