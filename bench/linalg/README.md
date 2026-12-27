# Dense linear algebra comparison

This reproduces the CPU matrix product and pivoted linear solve workloads from the [linear algebra design notes](https://github.com/mizchi/playground/tree/main/2026-12-20-linalg-lib-design) with Blood implementations and a system reference. The Blood packages have no FFI dependency. Only this comparison needs Python 3.9 or later and LP64 libraries exporting `cblas_dgemm` and `dgesv_`.

```sh
just linalg-test
just linalg-bench
just linalg-bench --threads 4 256 512 1024
just linalg-bench --threads 4 --ozaki 16 128 256 512
just linalg-bench --threads 4 --ozaki exact 64 128 256
BLAS_LIB=libopenblas.so.0 LAPACK_LIB=libopenblas.so.0 just linalg-bench 63 128 257 511 512 513 1024 --rounds 9
```

The defaults are `libblas.so.3` and `liblapack.so.3`. Set both paths explicitly when comparing with an optimized build. Use an odd round count. For single-thread measurements on Linux, prefix the command with `taskset -c 3` to pin the run to CPU 3 if it is available.

## Procedure

- Compile the native Blood driver with `--opt 3`. Generate deterministic column-major FP64 data. A large anti-diagonal keeps A well-conditioned and forces row swaps across panels.
- Time C = AB at size n × n, and a recursive LU factorization followed by a solve with three right-hand sides. The DGEMM rate uses 2n³ operations. Times include packing, task dispatch and any Ozaki encoding and reconstruction.
- Send the same A, B and right-hand sides to the reference via Python ctypes. Set `BLOOD_THREADS` and request the same thread count from the reference (default 1). The reference may ignore the request. Use one warm-up per operation and report median elapsed times. Exclude input copies, post-run checks, serialization and process startup. The reference timings include the ctypes call overhead, which matters most for small sizes.
- Compare every product and solution entry with the reference, allowing 16 n ε times the largest reference magnitude. Reject scaled [factor and solve errors](../../pkgs/lapack#accuracy-checks) of 30 or 16 and above, respectively.

The `gemm` column reports the route taken by the standalone product. The `pool` column shows the Blood pool width. `--ozaki exact` can report `fallback` when even 16 moduli cannot represent every input without truncation. LU makes a separate decision per update. The same FP64 accuracy checks apply to all [Ozaki-II settings](../../pkgs/blas#ozaki-ii-for-dgemm). Lower fixed counts can fail these checks.

## Thread scaling

Ryzen 7 7700, Linux x86-64, unpinned, Blood 0.0.25, OpenBLAS 0.3.26 pthread, five timed rounds. All rows passed the reference checks. DGEMM reports equivalent FP64 GFLOP/s including conversion costs. GESV uses three right-hand sides.

| Blood kernel | n | DGEMM 1 thread | DGEMM 4 threads | GESV 1 thread (ms) | GESV 4 threads (ms) |
| --- | ---: | ---: | ---: | ---: | ---: |
| FP64 | 256 | 64.04 | 127.64 | 0.751 | 0.957 |
| FP64 | 512 | 59.02 | 156.57 | 5.616 | 5.834 |
| FP64 | 1024 | 52.15 | 196.58 | 28.415 | 25.437 |
| Ozaki-II, 16 moduli | 128 | 0.96 | 2.39 | 3.325 | 3.098 |
| Ozaki-II, 16 moduli | 256 | 0.97 | 3.46 | 20.486 | 15.126 |
| Ozaki-II, 16 moduli | 512 | 1.23 | 4.01 | 127.111 | 82.779 |

At n = 1024, OpenBLAS with four threads requested measured 215.53 GFLOP/s and 17.187 ms alongside Blood FP64. The portable INT8 implementation runs much slower than FP64 on this CPU. Parallel LU retains serial panels and solves, and dispatch can outweigh the gain on small updates.

## Single-thread sample

Ryzen 7 7700, Linux x86-64, CPU 3, Blood 0.0.25, OpenBLAS 0.3.26 pthread, one thread, nine timed rounds. Higher is better for DGEMM and lower is better for GESV.

| n | Blood DGEMM GFLOP/s | OpenBLAS GFLOP/s | Blood GESV ms | OpenBLAS ms | Factor error | Solve error |
| ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| 63 | 49.18 | 52.09 | 0.032 | 0.018 | 0.0260 | 0.0227 |
| 128 | 60.46 | 59.68 | 0.136 | 0.071 | 0.0379 | 0.0200 |
| 257 | 53.93 | 60.64 | 0.716 | 0.383 | 0.0367 | 0.0178 |
| 511 | 42.01 | 52.49 | 5.371 | 2.915 | 0.0121 | 0.0140 |
| 512 | 32.57 | 53.14 | 6.815 | 2.850 | 0.0208 | 0.0137 |
| 513 | 37.75 | 54.22 | 5.651 | 2.992 | 0.0301 | 0.0117 |
| 1024 | 32.35 | 57.32 | 34.849 | 20.350 | 0.0189 | 0.00845 |

Performance varied between runs. At 1024 an earlier seven-round run on the same code measured 14.86 GFLOP/s and 80.253 ms for Blood. The sizes around 512 expose sensitivity to the leading dimension. These measurements cover square FP64 matrices and the double-precision solver only.
