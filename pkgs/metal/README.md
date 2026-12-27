# metal

Compute, copies, textures and rendering with Apple's Metal on macOS.

Covers the parts of the Rust crates [`metal`](https://crates.io/crates/metal) 0.33.0 and [`objc2-metal`](https://crates.io/crates/objc2-metal) 0.3.2 listed below, with an API designed for Blood instead of a copy of the Objective-C one. Written for [Blood](https://blood-lang.org/) 0.0.25. For ready-made kernels see [`metal_mps`](../metal_mps), and for a window [`metal_window`](../metal_window).

```sh
blood pkg add github:mizchi/blood_libs@metal-v0.1.2 --path pkgs/metal
```

Add it with `Dep { name: "metal", allow_ffi: true }`. It builds a small Objective-C file, so it needs the Xcode command line tools.

```blood
provide { metal.Gpu } {
    let device = metal.Device.system_default()?
    defer device.close()
    let queue = device.queue()?
    defer queue.close()
    let twice = device.kernel("kernel void twice(device float* v [[buffer(0)]], uint i [[thread_position_in_grid]]) { v[i] *= 2; }", "twice")?
    defer twice.close()
    let data = device.buffer_f32([1.0f32, 2.0, 3.0])?
    defer data.close()

    let e = queue.commands()?.compute()
    e.buffer(0, data)
    e.dispatch(twice, metal.Size { w: 3 }, metal.Size { w: 3 })
    let gpu_seconds = e.end().run()?

    let out = [0.0f32, 0.0, 0.0]
    data.read_f32(0, mut out)?
    assert out == [2.0f32, 4.0, 6.0] && gpu_seconds >= 0.0
}
```

## What is in it

| | |
| --- | --- |
| Device | Name, limits, Apple GPU family, allocated memory |
| Buffers | Shared and private storage, checked reads and writes of `f32`, `u32` and bytes |
| Shaders | Compiling MSL source, function constants, the compiler's log on failure |
| Compute | Threads, threadgroups and indirect dispatch, threadgroup memory, serial or concurrent encoders, barriers |
| Copies | Buffer to buffer, buffer to texture and back, fill, mipmaps |
| Textures | 2D in ten formats, MSAA, samplers |
| Rendering | One colour attachment with depth, MSAA resolve, blending, culling, scissor, indexed and instanced draws |
| Layers | Drawables of a `CAMetalLayer` and presenting them, with or without vsync |
| Events | Ordering work between queues and with the CPU |

## Mistakes the types and checks catch

- Every GPU object is `linear`. Forgetting `close`, or closing twice, does not compile.
- Opening an encoder takes the `Commands`, and `end` gives them back. Two open encoders, an encoder left open, and encoding after `commit` do not compile. Metal aborts the process on these.
- Encoding calls do not fail one by one. An offset out of range, an oversized threadgroup or a pipeline that does not match the render target is remembered, and `commit` (or `run`) returns the first as `Error.Encode { call, reason }` without sending anything to the GPU.

These are not checked: whether a kernel stays inside its buffers, whether everything a shader reads was bound, and whether the CPU touches a shared buffer while the GPU uses it. Set `MTL_DEBUG_LAYER=1` or `MTL_SHADER_VALIDATION=1` while developing.

## Differences from the crates

- Not included: precompiled `.metallib` files, heaps, argument buffers, ray tracing, mesh shaders, several colour attachments, vertex descriptors (read vertices from a buffer with `[[vertex_id]]`), 3D and array textures, and Metal 4.
- `Commands.as_raw` gives the `id<MTLCommandBuffer>` to packages that encode their own work, as `metal_mps` does. `Layer.as_raw` gives the `CAMetalLayer` to those that make their own window. Packages that encode report mistakes with `Commands.refuse`.

## Verification

`just metal-test` runs the tests on the GPU of the machine with Metal's API validation on. It was run on an Apple M3 Pro. The package type-checks on Linux but cannot be linked there.

## Licence

MIT. See [LICENSE](LICENSE). No code was taken from the crates.
