# metal_window

A macOS window to draw in with [`metal`](../metal), with keyboard, mouse and wheel input. It calls AppKit directly, so there is no GLFW to install.

Covers what the Rust crate [`raw-window-metal`](https://crates.io/crates/raw-window-metal) does, and the small part of a window library that a game or a viewer needs. Written for [Blood](https://blood-lang.org/) 0.0.26.

```sh
blood pkg add github:mizchi/blood_libs@metal_window-v0.1.4 --path pkgs/metal_window
```

Add both `metal` and `metal_window` with `allow_ffi: true`, and [`game_loop`](../game_loop) for the button states.

```blood
fn run(d: metal.Device, q: metal.Queue) needs { metal.Gpu, metal_window.Cocoa } fails { metal.Error, metal_window.Error } {
    let w = metal_window.Window.open(d, "Example", 640, 480)?
    defer w.close()
    while w.poll() && !w.keys.just_pressed(metal_window.KEY_ESCAPE) {
        let commands = q.commands()?
        let .Some(next) = w.next() else { commands.discard(); continue }
        let done = commands.render(metal.Pass.color(next.texture, .Some([0.1, 0.4, 0.8, 1.0]))).end()
        done.present(move next)
        done.commit()?.detach()
    }
}
```

- Open windows on the main thread. Elsewhere `open` returns `Error.MainThread`.
- `open` and `set_size` take points. `width`, `height`, `mouse_x` and `mouse_y` are pixels, twice as many on a Retina display. The drawables follow the size of the window.
- `next` waits for the display when `vsync` is on. It returns `.None` while the window is minimized or the layer cannot be resized. After a failed resize, `width` and `height` stay at zero until a later poll succeeds.
- `hidden` is true when nothing of the window can be seen, which includes a locked screen. Frames are then dropped by the system.
- For fixed updates call `poll_events` once per frame and `capture` once per tick. A key pressed and released between two ticks still counts as one press. Key numbers are those of GLFW, as in [`wgpu_glfw`](../wgpu_glfw).
- The close button and Command+Q make `poll` return false. The window stays until `close`.

Not included: text input and input methods, gamepads, cursor capture, and drawing while the user drags an edge of the window (AppKit holds the loop until the drag ends).

## Verification

`just metal-test` opens small windows behind the others and sends them real AppKit events. If they can be seen, it also checks that frames reached the display. `just metal-demo` shows a spinning cube, and `just metal-demo --shot` writes it to `dist/metal/cube.png`.

## Licence

MIT. See [LICENSE](LICENSE). No code was taken from the crate.
