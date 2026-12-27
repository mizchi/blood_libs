# game_app

A fixed update loop for [wgpu_glfw](../wgpu_glfw). See [Lantern Run](../../tests/game/lantern) for setup, key bindings and audio.

Implement `Game.update` and `Game.draw`, open an `App` and defer `app.close()`. Bind action IDs with `app.bindings.bind(0, .Key(32))`. Call `app.run(mut game)?` to run until the window closes or an update returns false.

For custom presentation, call `frame()` once per display frame and loop over `next()` before drawing. The first frame runs one update. The clock defaults to 60 updates per second with at most five per frame. Interpolate the previous and current state with `app.alpha`. Input coordinates use the logical size passed to `App.open`.

For a replay, create `Input.new()` and call `advance` with the held action IDs once per tick. Set pointer coordinates and analog axes separately when needed.

For 3D, implement `Game3d.update` and `Game3d.draw` and call `app.run_3d(mut game, mut gpu, mut stage)?`. Register meshes before entering the loop. Begin the stage with a camera every draw, then submit instances and draw the HUD into the supplied transparent canvas. See [Tidegate](../../engine).
