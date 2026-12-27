// Box2D と Box3D が使う SSE2 の命令を、Wasm SIMD で書いたもの。
#pragma once
#include <wasm_simd128.h>
#include <math.h>
typedef v128_t __m128;
typedef v128_t __m128i;
#define SSE static inline __attribute__((always_inline))
#define _MM_SHUFFLE(z,y,x,w) (((z)<<6)|((y)<<4)|((x)<<2)|(w))
#define _mm_shuffle_ps(a,b,m) wasm_i32x4_shuffle(a,b,(m)&3,((m)>>2)&3,(((m)>>4)&3)+4,(((m)>>6)&3)+4)
#define _MM_HINT_T0 0
#define _mm_prefetch(p,h) ((void)(p))
#define _mm_pause() ((void)0)
#define _mm_getcsr() 0u
#define _mm_slli_epi32(a,n) wasm_i32x4_shl(a,n)
SSE __m128 _mm_loadu_ps(const float* p) { return wasm_v128_load(p); }
SSE __m128 _mm_load_ps(const float* p) { return wasm_v128_load(p); }
SSE void _mm_storeu_ps(float* p, __m128 a) { wasm_v128_store(p, a); }
SSE void _mm_store_ps(float* p, __m128 a) { wasm_v128_store(p, a); }
SSE __m128i _mm_load_si128(const __m128i* p) { return wasm_v128_load(p); }
SSE __m128i _mm_loadu_si128(const void* p) { return wasm_v128_load(p); }
SSE __m128i _mm_loadl_epi64(const void* p) { return wasm_v128_load64_zero(p); }
SSE __m128 _mm_load_ss(const float* p) { return wasm_v128_load32_zero(p); }
SSE int _mm_movemask_ps(__m128 a) { return wasm_i32x4_bitmask(a); }
SSE __m128 _mm_add_ps(__m128 a, __m128 b) { return wasm_f32x4_add(a, b); }
SSE __m128 _mm_sub_ps(__m128 a, __m128 b) { return wasm_f32x4_sub(a, b); }
SSE __m128 _mm_mul_ps(__m128 a, __m128 b) { return wasm_f32x4_mul(a, b); }
SSE __m128 _mm_div_ps(__m128 a, __m128 b) { return wasm_f32x4_div(a, b); }
SSE __m128 _mm_min_ps(__m128 a, __m128 b) { return wasm_f32x4_pmin(b, a); }
SSE __m128 _mm_max_ps(__m128 a, __m128 b) { return wasm_f32x4_pmax(b, a); }
SSE __m128 _mm_sqrt_ps(__m128 a) { return wasm_f32x4_sqrt(a); }
SSE __m128 _mm_rsqrt_ps(__m128 a) { return wasm_f32x4_div(wasm_f32x4_splat(1), wasm_f32x4_sqrt(a)); }
SSE __m128 _mm_and_ps(__m128 a, __m128 b) { return wasm_v128_and(a, b); }
SSE __m128 _mm_or_ps(__m128 a, __m128 b) { return wasm_v128_or(a, b); }
SSE __m128 _mm_xor_ps(__m128 a, __m128 b) { return wasm_v128_xor(a, b); }
SSE __m128 _mm_andnot_ps(__m128 a, __m128 b) { return wasm_v128_andnot(b, a); }
SSE __m128i _mm_or_si128(__m128i a, __m128i b) { return wasm_v128_or(a, b); }
SSE __m128i _mm_add_epi32(__m128i a, __m128i b) { return wasm_i32x4_add(a, b); }
SSE __m128 _mm_cmple_ps(__m128 a, __m128 b) { return wasm_f32x4_le(a, b); }
SSE __m128 _mm_cmplt_ps(__m128 a, __m128 b) { return wasm_f32x4_lt(a, b); }
SSE __m128 _mm_cmpgt_ps(__m128 a, __m128 b) { return wasm_f32x4_gt(a, b); }
SSE __m128 _mm_cmpge_ps(__m128 a, __m128 b) { return wasm_f32x4_ge(a, b); }
SSE __m128 _mm_cmpeq_ps(__m128 a, __m128 b) { return wasm_f32x4_eq(a, b); }
SSE __m128i _mm_cmpeq_epi32(__m128i a, __m128i b) { return wasm_i32x4_eq(a, b); }
SSE __m128i _mm_cmplt_epi32(__m128i a, __m128i b) { return wasm_i32x4_lt(a, b); }
SSE __m128 _mm_set1_ps(float x) { return wasm_f32x4_splat(x); }
SSE __m128 _mm_set_ps1(float x) { return wasm_f32x4_splat(x); }
SSE __m128 _mm_setr_ps(float a, float b, float c, float d) { return wasm_f32x4_make(a, b, c, d); }
SSE __m128 _mm_setzero_ps(void) { return wasm_f32x4_splat(0); }
SSE __m128i _mm_set1_epi32(int x) { return wasm_i32x4_splat(x); }
SSE __m128i _mm_setr_epi32(int a, int b, int c, int d) { return wasm_i32x4_make(a, b, c, d); }
SSE __m128i _mm_set_epi32(int a, int b, int c, int d) { return wasm_i32x4_make(d, c, b, a); }
SSE __m128i _mm_setzero_si128(void) { return wasm_i32x4_splat(0); }
SSE __m128 _mm_castsi128_ps(__m128i a) { return a; }
SSE __m128i _mm_castps_si128(__m128 a) { return a; }
SSE float _mm_cvtss_f32(__m128 a) { return wasm_f32x4_extract_lane(a, 0); }
SSE int _mm_cvtsi128_si32(__m128i a) { return wasm_i32x4_extract_lane(a, 0); }
SSE __m128 _mm_unpacklo_ps(__m128 a, __m128 b) { return wasm_i32x4_shuffle(a, b, 0, 4, 1, 5); }
SSE __m128 _mm_unpackhi_ps(__m128 a, __m128 b) { return wasm_i32x4_shuffle(a, b, 2, 6, 3, 7); }
SSE __m128 _mm_movelh_ps(__m128 a, __m128 b) { return wasm_i64x2_shuffle(a, b, 0, 2); }
SSE __m128 _mm_movehl_ps(__m128 a, __m128 b) { return wasm_i64x2_shuffle(b, a, 1, 3); }
#undef SSE
