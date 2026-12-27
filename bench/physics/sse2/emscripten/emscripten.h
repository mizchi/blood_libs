// Box2D と Box3D は __EMSCRIPTEN__ があるときだけ、Wasm で SIMD を使う。ここにあるのは、そのときに要る関数。
#pragma once
static inline double emscripten_get_now(void) { return 0; }
