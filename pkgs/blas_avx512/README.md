# blas_avx512

Optional native FP64 kernel for [blas](../blas) and [lapack](../lapack). The package contains a C11 intrinsic kernel compiled by Blood. The core packages remain independent of C and of this package. No system BLAS library is required.

## Use

Add `Dep { name: "blas_avx512", caps: [.Scheduler], allow_ffi: true }` alongside `Dep { name: "blas", caps: [.Scheduler] }` in the calling package. Declare `.Scheduler` and provide the layers at `main` or a test.

```blood
let s = blas.Layout.row_major(128, 128)
let a = Vec.filled(128 * 128, 1.0f64)
let c = Vec.filled(128 * 128, 0.0f64)
let work = blas.Workspace.new()
provide { std.tasks.PoolTasks, blas_avx512.Native, blas_avx512.Avx512 } {
    let _ = work.autotune_using(4)?
    work.dgemm_using(1.0, s.bind(a[..]), s.bind(a[..]), 0.0, mut c.view_of_mut(), s, 4)?
}
assert c[0] == 128.0
```

The last argument is the worker limit. One worker also supports the native kernel. The calibration step is optional. Helpers that accept the current backend declare `needs { std.tasks.Tasks, blas.TileKernel }`. Provide `blas.Portable` to use the same helpers without FFI. For recursive LU, `lapack.getrf_using` and `lapack.gesv_using` have the same argument lists as their parallel counterparts.

## Dispatch

On x86-64 with GCC or Clang, only the kernel function is compiled for AVX-512F and FMA. `blas_avx512.available()` queries support in the `Native` service. The adapter falls back to the portable kernel on unsupported hosts or for scattered output. The adapter accelerates packed FP64 updates. Direct products and successful Ozaki-II products keep their own kernels.

The kernel reads two packed groups of four rows and two groups of eight columns per step. It accumulates an 8 × 16 tile in 16 vector registers. The fringe uses 4 × 8 tiles and masked stores. With zero β it skips reading the destination.

Run `just linalg-test` or `just linalg-bench --avx512 --tune --threads 4 512 1024`.
