# wgpu

Blood services for [wgpu-native v29.0.1.1](https://github.com/gfx-rs/wgpu-native/releases/tag/v29.0.1.1), based on [Kagura's Blood port](https://github.com/mizchi/gamedesign/tree/main/experiments/blood/wgpu). The link configuration targets Linux x86_64 and macOS arm64 (Metal). On macOS the compute tests pass. `just wgpu-test` stops there at a test that requires a Vulkan adapter. Headless rendering works with Mesa's software Vulkan driver.

## Setup

From this repository, use Blood 0.0.25, Clang, curl, unzip, a Vulkan loader and a driver. On Debian or Ubuntu, the Vulkan packages are `libvulkan1` and `mesa-vulkan-drivers`.

```sh
just wgpu-setup
just wgpu-test
just wgpu-demo
```

The test and demo commands run setup automatically. Setup verifies the release archive's SHA-256 and installs its two headers and static library under ignored `vendor/` directories. To use an existing SDK, set `WGPU_NATIVE_DIR` to an absolute prefix containing `include/webgpu/{webgpu,wgpu}.h` and `lib/libwgpu_native.a` from the same release. The native files are excluded from Git. For a separate checkout, make these files available on the compiler and linker's system search paths or run setup in the checkout containing the packages.

## Browser WebGPU

[The browser bindings](browser.mjs) implement the subset of `Setup` and `Frame` used by `wgpu_render.Renderer.render_world`. The host requests a WebGPU adapter and device before instantiation. Pass `sceneImports(adapter, device).env` as the Wasm `env` module, then call `attach(instance.exports.memory)` on the same bindings before running the module. `withView(view, draw)` lends a canvas texture view to one synchronous draw. The browser retains submitted resources after the handle is released.

The ABI follows [sys.blood](sys.blood) on wasm32. The descriptor offsets, vertex layouts and enum mappings in the bindings must match the Blood structs and [native shim](shim.c). See [Tidegate](../../engine/web) for the linker allowlist and surface lifecycle. These bindings cover 3D scene draws only. Compute, readback, post-processing and the 2D canvas still use the native backend.

## Adapter selection

Allow FFI in the calling package with `ffi: Ffi {}` and `Dep { name: "wgpu", allow_ffi: true }`. This function reads the adapter properties without creating a device.

```blood
fn probe() -> Option<wgpu.AdapterInfo> needs { wgpu.Setup } {
    let options = wgpu.AdapterOptions { backend: .Vulkan, power: .Low }
    let .Some(instance) = options.instance() else { return .None }
    defer wgpu.Setup.release_instance(instance)
    let .Some(adapter) = options.request(instance, .None) else { return .None }
    defer wgpu.Setup.release_adapter(adapter)
    adapter.info()
}
```

On macOS use `.Auto`, which selects Metal. Elsewhere choose `.Auto`, `.Vulkan` or `.GL` when creating the instance. The power preference is `.High` by default and also accepts `.Default` and `.Low`. Set `force_fallback: true` to require a fallback adapter. Pass `.Some(surface)` to request an adapter compatible with a window. The returned name, backend, kind, vendor and device IDs and resource limits remain usable after releasing the adapter.

`Setup` owns the creation and release functions. `Frame` records and submits GPU work. Copying a raw handle does not increment its reference count. Release each acquired reference once. For automatic setup and a single close operation, see [wgpu_render](../wgpu_render). The [raw tests](../../tests/wgpu/wgpu/sys_tests.blood) check descriptor layouts and draw a triangle.

## Compute

`Setup.compute_pipeline` uses a WGSL `main` entry point and infers the pipeline layout. `Setup.compute_group` binds up to 16 whole buffers to consecutive bindings in group 0. Record one compute pass with `Frame.dispatch` and copy the result to a staging buffer with `Frame.copy_buffer`. After submission, `Setup.read_f32` waits, maps and copies into a mutable float slice. Release the bind group, compute pipeline and buffers when done. See [blas_wgpu](../blas_wgpu) for a complete tiled SGEMM.
