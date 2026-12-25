#!/bin/sh
# Compila nodesort a un .wasm secuencial e incrusta el binario en la página del motor.
#
# Requisitos: emcc (Emscripten 3.1 o posterior) en el PATH; por ejemplo, con emsdk:
#   source /ruta/a/emsdk/emsdk_env.sh
# Uso (desde la raíz del repo):  sh examples/wasm/build.sh
# Salida: examples/wasm/build/nodesort.wasm y docs/motor/index.html actualizado.
# SPDX-License-Identifier: MIT
set -eu

HERE=$(cd "$(dirname "$0")" && pwd)
ROOT=$(cd "$HERE/../.." && pwd)
OUT="$HERE/build"
mkdir -p "$OUT"

# Sin -pthread: la capa de hilos no crea ningún hilo porque la biblioteca se llama con threads = 1.
emcc -O3 -DNDEBUG -std=c11 \
  -I"$ROOT/include" -I"$ROOT/src" \
  "$ROOT/src/nodesort.c" "$ROOT/src/sort.c" "$ROOT/src/thread.c" \
  "$HERE/nodesort_wasm.c" \
  -sSTANDALONE_WASM=1 \
  -sEXPORTED_FUNCTIONS=_nodesort_wasm_kv_u64,_malloc,_free \
  -Wl,--no-entry \
  -o "$OUT/nodesort.wasm"

node "$HERE/embed.js" "$OUT/nodesort.wasm" "$ROOT/docs/motor/index.html"
ls -l "$OUT/nodesort.wasm"
