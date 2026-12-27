# blas_wgpu

Synchronous FP32 matrix multiplication for large dense matrices using [wgpu-native](../wgpu). The [CPU BLAS](../blas) package has no dependency on this adapter. Add both `blas_wgpu` and `wgpu` with `allow_ffi: true` and add `blas` to the caller's dependencies. See the [benchmark package](../../tests/wgpu/compute-bench).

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

`gpu.sgemm(alpha, a, b, beta, mut c, out)?` computes C ← αAB + βC. It accepts the same element strides and offsets as CPU SGEMM. The host uploads contiguous rows directly and packs other views into scratch. Each 16×16 workgroup cooperatively loads two tiles with zero padding at the edges. A zero β skips the upload and read of C. Empty products and zero α use the CPU scaling path. Floating-point rounding can differ between drivers.

Keep `Compute` open for repeated calls. It reuses the pipeline, device buffers, bind group and host scratch while the sizes fit. Each call includes host transfers, waits for completion and scatters the result to C only on success. Each packed matrix must fit one storage binding. The dispatch supports up to 65,535 workgroups per axis and 32-bit WGSL indexing. Oversize requests return `Error.Limit`. Driver failures are reported to the caller. Inspect `gpu.info.kind` to detect a software adapter (`.Cpu`).

## Verification

On Linux x86_64 follow the [driver setup](../wgpu#setup), then run the following commands.

```sh
just linalg-gpu-test
just linalg-gpu-bench
```

The benchmark prints the adapter name, backend and kind. It compares all outputs with serial CPU SGEMM using small integers whose products and sums are exact in FP32. Timings are medians of five calls after one warm-up per size. They include transfers and readback. Software Vulkan drivers are useful for correctness checks. Measure on the target device before selecting this backend.

## TODO — Verify SGEMM on a physical GPU

The initial Vulkan run used Mesa llvmpipe (`Kind.Cpu`). It passed the correctness checks. Hardware performance remains unverified.

- [ ] Run `just linalg-gpu-test` and `just linalg-gpu-bench` on a discrete or integrated GPU. Confirm the benchmark reports `Kind.Discrete` or `Kind.Integrated` and record the adapter name, backend and driver version.
- [ ] Check that the tests pass and the benchmark matches CPU SGEMM at all three sizes (128, 257 and 512), including the partial tiles at 257.
- [ ] Record the median CPU and GPU times including transfers and readback. Extend the [benchmark](../../tests/wgpu/compute-bench/main.blood) to 1024 and 2048 and report the smallest tested size where the GPU wins, if any.
