#include <stddef.h>
#include <stdint.h>

#if defined(__APPLE__)
#include <Accelerate/Accelerate.h>
#endif

uint32_t blood_autograd_accelerate_available(void) {
#if defined(__APPLE__)
    return 1;
#else
    return 0;
#endif
}

uint32_t blood_autograd_accelerate_sgemm(const float *a, size_t a_len, uint32_t ta, const float *b, size_t b_len, uint32_t tb,
                                         float beta, float *c, size_t c_len, uint64_t m, uint64_t k, uint64_t n) {
#if defined(__APPLE__)
    if (m > INT32_MAX || k > INT32_MAX || n > INT32_MAX || a_len != m * k || b_len != k * n || c_len != m * n) return 0;
    cblas_sgemm(CblasRowMajor, ta ? CblasTrans : CblasNoTrans, tb ? CblasTrans : CblasNoTrans, (int)m, (int)n, (int)k, 1.0f,
                a, ta ? (int)m : (int)k, b, tb ? (int)k : (int)n, beta, c, (int)n);
    return 1;
#else
    (void)a; (void)a_len; (void)ta; (void)b; (void)b_len; (void)tb; (void)beta; (void)c; (void)c_len; (void)m; (void)k; (void)n;
    return 0;
#endif
}
