# character3d

Fixed-step movement for an upright box in a [collision3d](../collision3d) world. Create a `Motor` with the center position and set `Config.half` to the half extents. Call `motor.tick(world, cfg, direction, jump_pressed, dt)` with a horizontal input vector, a jump edge and seconds. Input length is clamped to one. The optional `floor` identifies the supporting collider.

The motor sweeps and slides up to six times. It checks headroom, clearance and landing before stepping up. Set `min_floor_y` to the cosine of the maximum walkable angle. `snap` controls downhill adhesion. Update translating platforms with `World.set` before each tick. The motor follows their translation. Rotating supports and dynamic rigid-body impulses are outside this controller.

See [movement tests](motor_tests.blood) and [Tidegate](../../engine).
