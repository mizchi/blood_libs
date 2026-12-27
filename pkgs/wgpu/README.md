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

[The browser bindings](browser.mjs) implement the subset of `Setup` and `Frame` used by `wgpu_render.Renderer.render_world` and `TextureBlitter`. The host requests a WebGPU adapter and device before instantiation. Pass `sceneImports(adapter, device).env` as the Wasm `env` module, then call `attach(instance.exports.memory)` on the same bindings before running the module. `withView(view, draw)` lends a canvas texture view to one synchronous draw. The browser retains submitted resources after the handle is released.

The ABI follows [sys.blood](sys.blood) on wasm32. The descriptor offsets, vertex layouts and enum mappings in the bindings must match the Blood structs and [native shim](shim.c). See [Tidegate](../../engine/web) for the linker allowlist and surface lifecycle. Compute, readback, post-processing and the 2D canvas still use the native backend.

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

## Texture blits

[`TextureBlitter`](blit.blood) ports [Rust wgpu 31.0.1](https://github.com/gfx-rs/wgpu/blob/c1581b33f57e9fa48a2fa9dcaa2f7d367abd4951/wgpu/src/util/texture_blitter.rs) and its fullscreen shader under the [MIT license](LICENSE.wgpu). The Blood method `blit` corresponds to Rust's `copy`. It draws the entire source into the entire destination, including when their sizes or color formats differ. The destination can be a surface without `TEXTURE_COPY_DST`.

```blood
fn resize(device: wgpu.Device, encoder: wgpu.CommandEncoder, src: wgpu.TextureView, dst: wgpu.TextureView)
    needs { wgpu.Setup, wgpu.Frame } fails { wgpu.BlitError } {
    let b = wgpu.BlitOptions { filter: .Linear }.build(device, wgpu.FORMAT_RGBA8)?
    defer b.close()
    b.blit(encoder, src, dst)?
}
```

For repeated draws, keep a blitter per device, destination format, filter and blend state. Submit the encoder yourself. Close the blitter before releasing the device.

- Use non-overlapping, single-sampled 2D views on the same device. The source needs `TEXTURE_BINDING` and a float sample type. The destination needs `TEXTURE_RENDER`, a single mip level and the format passed to `build`. Passing the same handle twice returns `SameView`. WebGPU validates aliasing between distinct views.
- `TextureBlitter.new(device, format)` selects nearest sampling and replacement. It accepts unfilterable sources such as `FORMAT_R32_FLOAT`. Linear sampling requires a filterable source. Set `BlitOptions.blend` to `.Some(state)` to blend with the existing destination color.
- For mipmaps, allocate a single-layer 2D texture in the destination format with `TEXTURE_BINDING | TEXTURE_RENDER` and `mip_level_count: wgpu.mip_level_count(width, height)`. Upload level zero, then call `b.generate_mipmaps(encoder, texture)?` on a blitter without blending. Each pass samples the preceding level. A single-level texture needs no passes. Use `Setup.mip_view(texture, level)` to create a view of a specific level and release the resulting view when done.

`just wgpu-test` checks [the output pixels](../../tests/wgpu/wgpu_render/blit_tests.blood) against [Rust reference cases](../../tests/wgpu/blit_reference.rs). To print the reference values again with Vulkan, run `cargo +nightly -Zscript tests/wgpu/blit_reference.rs` from the repository root. The Blood tests use the recorded values and require no Rust toolchain.

## Compute

`Setup.compute_pipeline` uses a WGSL `main` entry point and infers the pipeline layout. `Setup.compute_group` binds up to 16 whole buffers to consecutive bindings in group 0. Record one compute pass with `Frame.dispatch` and copy the result to a staging buffer with `Frame.copy_buffer`. After submission, `Setup.read_f32` waits, maps and copies into a mutable float slice. Release the bind group, compute pipeline and buffers when done. See [blas_wgpu](../blas_wgpu) for a complete tiled SGEMM.
