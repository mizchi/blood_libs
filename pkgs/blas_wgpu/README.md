# blas_wgpu

Synchronous FP32 matrix multiplication for large dense matrices using [wgpu-native](../wgpu). The [CPU BLAS](../blas) package has no dependency on this adapter. Add both `blas_wgpu` and `wgpu` with `allow_ffi: true` and add `blas` to the caller's dependencies. Pass `--caps Scheduler` for both `blas` and `blas_wgpu` so Blood can check the CPU kernels. See the [benchmark package](../../tests/wgpu/compute-bench).

```blood
provide { wgpu.Setup, wgpu.Frame } {
    let gpu = blas_wgpu.Compute.open(wgpu.AdapterOptions {})?
    defer gpu.close()
    let s = blas.Layout.row_major(512, 512)
    let a = Vec.filled(512 * 512, 1.0f32)
    let b = Vec.filled(512 * 512, 2.0f32)
    let c = Vec.filled(512 * 512, 0.0f32)
    gpu.sgemm(1.0, s.bind(a[..]), s.bind(b[..]), 0.0, mut c.view_of_mut(), s)?
    assert c[0] == 1024.0
}
```

`gpu.sgemm(alpha, a, b, beta, mut c, out)?` computes C ← αAB + βC. It accepts the same element strides and offsets as CPU SGEMM. The host uploads contiguous rows directly when both dimensions are multiples of four and packs other views into zero-padded scratch. With a column-major C it computes Cᵀ = BᵀAᵀ, so all-column-major calls cost the same as row-major ones. Each shader invocation computes a 4×4 block of C. A zero β skips the upload and read of C. Empty products and zero α use the CPU scaling path. Floating-point rounding can differ between drivers.

Keep `Compute` open for repeated calls. It reuses the pipeline, device buffers, bind group and host scratch while the sizes fit. Each call includes host transfers, waits for completion and scatters the result to C only on success. Each padded matrix must fit one storage binding. The dispatch supports up to 65,535 workgroups per axis and 32-bit WGSL indexing. Oversize requests return `Error.Limit`. Driver failures are reported to the caller. Inspect `gpu.info.kind` to detect a software adapter (`.Cpu`).

## Verification

On Linux x86_64 or macOS arm64 follow the [driver setup](../wgpu#setup), then run the following commands.

```sh
just linalg-gpu-test
just linalg-gpu-bench
```

The benchmark prints the adapter name, backend and kind. It compares all outputs with serial and parallel CPU SGEMM using small integers whose products and sums are exact in FP32. Timings are medians of five calls after one warm-up per size. They include transfers and readback. Software Vulkan drivers are useful for correctness checks. Measure on the target device before selecting this backend.

## Apple M3 Pro sample

Metal, Blood 0.0.25, `--opt 3`, square matrices. Times are in milliseconds and include transfers and readback. The first three columns come from one run of `just linalg-gpu-bench`, which runs the CPU products between GPU calls. The last column is the median of 15 consecutive GPU calls.

| n | CPU serial | CPU parallel | wgpu | wgpu, consecutive calls |
| ---: | ---: | ---: | ---: | ---: |
| 128 | 0.55 | 0.17 | 1.13 | 0.52 |
| 257 | 3.95 | 0.47 | 1.20 | 0.58 |
| 512 | 12.42 | 1.79 | 1.17 | 0.72 |
| 1024 | 99.00 | 15.70 | 3.77 | 2.22 |
| 2048 | 1737.49 | 270.32 | 20.50 | 11.21 |

On this machine the parallel CPU path is faster at n = 257 and the GPU is faster from n = 512.

Shader variants measured on the same GPU at n = 2048, GPU time only: a 4×8 workgroup took 7.0 ms against 7.7 ms for 8×8. Larger blocks per invocation (4×8, 8×4, 8×8, 4×16) took 8.0 ms or more. Repacking B into contiguous panels took 9.9 ms including the packing pass. Splitting the depth into slices made no clear difference, and disabling the runtime checks gained about 2%.

## TODO — Verify SGEMM on a non-Apple GPU

The initial Linux Vulkan run used Mesa llvmpipe (`Kind.Cpu`) for correctness checks. The [M3 Pro measurements](#apple-m3-pro-sample) cover Metal on Apple silicon.

- [ ] Run `just linalg-gpu-test` and `just linalg-gpu-bench` on Linux x86_64 with a hardware Vulkan driver. Confirm `Kind.Discrete` or `Kind.Integrated` and record the adapter, backend and driver version.
- [ ] Check that GPU results match serial and parallel CPU SGEMM at all five sizes, including the partial tiles at 257.
- [ ] Record median times including transfers and readback. Report the smallest tested size at which the GPU beats the parallel CPU, if any.
