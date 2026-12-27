# wgpu_render

Draw [raster2d](../raster2d) canvases and [scene3d](../scene3d) stages with [wgpu](../wgpu). Based on [Kagura's native renderer](https://github.com/mizchi/kagura/tree/main/platform_native/gfx_wgpu_native) and its [Blood port](https://github.com/mizchi/gamedesign/tree/main/experiments/blood/native).

Run `just wgpu-demo` for a [complete example](../../tests/wgpu/demo.blood) that saves a lighthouse with shadows and a text overlay to `dist/wgpu/beacon.png`. See the [example manifest](../../tests/wgpu/package.blood) for FFI permissions and the [wgpu setup guide](../wgpu) for native dependencies.

```blood
fn frame() -> raster2d.Image needs { wgpu.Setup, wgpu.Frame } fails { wgpu_render.NoGpu } {
    let r = wgpu_render.Renderer.offscreen()?
    defer r.close()
    let target = r.make_offscreen(129, 64)?
    defer target.close()
    let c = raster2d.Canvas.new()
    c.begin(129, 64, raster2d.BLACK)
    c.rect(10.0, 10.0, 40.0, 20.0, raster2d.WHITE)
    r.render(c, target.screen)?
    target.read(r)?
}
```

Provide `wgpu.Setup` and `wgpu.Frame` at the call site. To select a backend or power preference, pass an `AdapterOptions` to `Renderer.offscreen_with`. The selected adapter and its limits are in `r.info`. If you already have an instance and adapter, `Renderer.new` takes ownership of both on success.

Reuse the renderer, target and canvas between frames. Rendering submits commands asynchronously. Reading the target waits for completion and returns tightly packed row-major RGBA8 pixels, including for widths that need GPU row padding. Close the target and scene resources before closing their renderer. `NoGpu.what` identifies the failed operation.

- `r.add(image)` uploads an image. Use its ID for sprites or an atlas, then call `r.sync(mut atlas)?` to upload dirty regions. `r.add_target(w, h)` allocates a texture for `Canvas.draw_to`.
- `Scenery.new(r, shadow_size, samples)` accepts 1 or 4 samples. Register meshes with `scenery.add(r, mut stage, mesh, image)?`. Use image 0 for white. `r.render_scene(mut scenery, stage, canvas, target.screen)?` draws the scene and then the canvas. Lighting, shadow maps, skinning, sky and particles use the same stage data as Kagura.
- `r.stats` and `scenery.stats` report the draw counts. Vertex and index buffers grow on demand. Pipelines are cached across frames.

Use [wgpu_glfw](../wgpu_glfw) to present the same drawing commands in an X11 window.
