# wgpu_glfw

GLFW and X11 window support for [wgpu_render](../wgpu_render), based on [Kagura's native Blood backend](https://github.com/mizchi/gamedesign/tree/main/experiments/blood/native).

Follow the [wgpu setup guide](../wgpu), then install GLFW and the X11 development files. On Debian or Ubuntu the packages are `libglfw3-dev` and `libx11-dev`. Alternatively, set `GLFW_DIR` to a prefix containing `include/GLFW` and `lib/libglfw.a` built for X11. Run `just wgpu-window-test` with a display or install `xvfb` and `xauth` for the automatic fallback when `DISPLAY` is unset.

Use `ffi: Ffi {}` and enable `allow_ffi: true` for dependencies on `wgpu`, `wgpu_render` and `wgpu_glfw`. Add `raster2d` for the canvas. Provide `wgpu.Setup`, `wgpu.Frame` and `wgpu_glfw.Glfw` at the call site.

```blood
fn run_window() needs { wgpu.Setup, wgpu.Frame, wgpu_glfw.Glfw } fails { wgpu_render.NoGpu } {
    let app = wgpu_glfw.App.open(c"Example", 640, 360, true)?
    defer app.close()
    let c = raster2d.Canvas.new()
    while app.poll() {
        c.begin(640, 360, raster2d.BLACK)
        c.rect(32.0, 32.0, 100.0, 80.0, raster2d.WHITE)
        let _ = app.present(c)?
    }
}
```

Use one app at a time on the main thread. Closing it terminates GLFW. `open_with` accepts `wgpu.AdapterOptions` as a fifth argument and requests a surface-compatible adapter. `poll` updates the key and mouse button states from [game_loop](../game_loop) and mouse coordinates in framebuffer pixels.

`present` and `present_scene` reconfigure the surface after a resize or `set_vsync` change. They return false for skipped frames such as a minimized window. The next frame retries acquisition. Turning off vsync prefers immediate presentation, then mailbox, with FIFO as a fallback.

For fixed updates, call `poll_events` once per display frame and `capture` once per simulation tick. Keyboard and mouse presses and accumulated wheel deltas survive frames without an update. `pad_id` identifies the first mapped GLFW gamepad, or -1 when absent. `pad` and `axes` expose its buttons and six analog axes. [game_app](../game_app) connects this loop to action bindings.
