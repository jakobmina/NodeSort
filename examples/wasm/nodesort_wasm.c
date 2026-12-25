/* Sequential WebAssembly entry point for nodesort (motor demo).
 * Built as a standalone .wasm with examples/wasm/build.sh; no JavaScript glue, no threads.
 * SPDX-License-Identifier: MIT */
#include <stddef.h>
#include <stdint.h>

#include <nodesort/nodesort.h>

#if defined(__wasm__)
#  define NS_WASM_EXPORT __attribute__((visibility("default")))
#else
#  define NS_WASM_EXPORT
#endif

/* Key-value sort of 64-bit keys with 8-byte values, on the calling thread.
 * Returns the nodesort_status code; on any failure both arrays are left intact.
 * `threads = 1` is set explicitly: wasm builds have no thread creation. */
NS_WASM_EXPORT int nodesort_wasm_kv_u64(uint64_t *keys, void *values, size_t n) {
    nodesort_options opt;
    nodesort_options_init(&opt);
    opt.threads = 1;
    return (int)nodesort_kv_u64(keys, values, sizeof(uint64_t), n, &opt);
}
