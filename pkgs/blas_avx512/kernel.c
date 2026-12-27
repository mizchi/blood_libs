#include <stddef.h>
#include <stdint.h>

// Build the entry points for the baseline CPU. Only the inner routine can
// issue AVX-512 instructions, after the OS and CPU support check.
#if defined(__x86_64__) && (defined(__GNUC__) || defined(__clang__))
#include <immintrin.h>
#define HAVE_TARGET 1
#define WIDE __attribute__((target("avx512f,fma")))
#endif

uint32_t blood_blas_avx512_available(void) {
#ifdef HAVE_TARGET
    return __builtin_cpu_supports("avx512f") && __builtin_cpu_supports("fma");
#else
    return 0;
#endif
}

#ifdef HAVE_TARGET
// An 8 by 16 register block consumes two adjacent groups of A and B.
// Preserve the Blood kernel's order of FMAs, including its beta epilogue.
WIDE static void multiply(const double (*a)[4], const double (*b)[8],
                          size_t k, double alpha, double beta,
                          double *c, size_t rows, size_t cols, size_t rs) {
    const __m512d scale = _mm512_set1_pd(alpha);
    const __m512d old = _mm512_set1_pd(beta);
    for (size_t j = 0; j < cols; j += 16) {
        const double (*right)[8] = b + (j / 8) * k;
        size_t i = 0;
        if (cols - j >= 16) {
            for (; rows - i >= 8; i += 8) {
                const double (*left)[4] = a + (i / 4) * k;
                __m512d lo[8] = {0}, hi[8] = {0};
                for (size_t p = 0; p < k; ++p) {
                    const __m512d x = _mm512_loadu_pd(right[p]);
                    const __m512d y = _mm512_loadu_pd(right[k + p]);
                    #pragma GCC unroll 8
                    for (size_t r = 0; r < 8; ++r) {
                        __m512d v = _mm512_set1_pd(left[p + (r / 4) * k][r % 4]);
                        lo[r] = _mm512_fmadd_pd(v, x, lo[r]);
                        hi[r] = _mm512_fmadd_pd(v, y, hi[r]);
                    }
                }
                for (size_t r = 0; r < 8; ++r) {
                    double *dst = c + (i + r) * rs + j;
                    __m512d x = _mm512_mul_pd(scale, lo[r]);
                    __m512d y = _mm512_mul_pd(scale, hi[r]);
                    if (beta != 0) {
                        x = _mm512_fmadd_pd(old, _mm512_loadu_pd(dst), x);
                        y = _mm512_fmadd_pd(old, _mm512_loadu_pd(dst + 8), y);
                    }
                    _mm512_storeu_pd(dst, x);
                    _mm512_storeu_pd(dst + 8, y);
                }
            }
        }
        // A is padded to four lanes. Mask the last column group so that
        // neither loads nor stores touch padding in the caller's matrix.
        for (size_t t = 0; t < 2 && j + 8 * t < cols; ++t) {
            size_t col = j + 8 * t;
            size_t n = cols - col;
            __mmask8 mask = n >= 8 ? 255 : (1u << n) - 1;
            for (size_t row = i; row < rows; row += 4) {
                const double (*left)[4] = a + (row / 4) * k;
                __m512d sums[4] = {0};
                for (size_t p = 0; p < k; ++p) {
                    __m512d x = _mm512_loadu_pd(right[t * k + p]);
                    for (size_t r = 0; r < 4; ++r)
                        sums[r] = _mm512_fmadd_pd(_mm512_set1_pd(left[p][r]), x, sums[r]);
                }
                for (size_t r = 0; r < 4 && row + r < rows; ++r) {
                    double *dst = c + (row + r) * rs + col;
                    __m512d x = _mm512_mul_pd(scale, sums[r]);
                    if (beta != 0) {
                        __m512d y = _mm512_maskz_loadu_pd(mask, dst);
                        // The portable store uses a separate multiply and add
                        // for the final, incomplete group of columns.
                        if (n >= 8) x = _mm512_fmadd_pd(old, y, x);
                        else x = _mm512_add_pd(x, _mm512_mul_pd(old, y));
                    }
                    _mm512_mask_storeu_pd(dst, mask, x);
                }
            }
        }
    }
}
#endif

// Blood passes the number of packed vectors for A/B, and doubles for C.
// Decline unsupported inputs before any writes. Use division for bounds checks.
uint32_t blood_blas_avx512_update(const double (*a)[4], size_t na,
                                  const double (*b)[8], size_t nb,
                                  uint64_t k, double alpha, double beta,
                                  double *c, size_t nc, uint64_t m, uint64_t n, uint64_t rs) {
#ifdef HAVE_TARGET
    if (!blood_blas_avx512_available() || !m || !n || !k ||
        !a || !b || !c || rs < n || nc < n || m - 1 > (nc - n) / rs ||
        (m - 1) / 4 + 1 > na / k || (n - 1) / 8 + 1 > nb / k)
        return 0;
    multiply(a, b, k, alpha, beta, c, m, n, rs);
    return 1;
#else
    return 0;
#endif
}
