# game_loop

Fixed time steps, button transitions, animation time and seeded random numbers.

Pass elapsed milliseconds to `Clock.advance`. Run that many updates and use `alpha` for interpolation. The default clock runs at 60 updates per second and drops excess time after five updates. Call `Buttons.update` once per frame with button IDs in 0–511.

`Timeline.advance` takes a delta and duration in the same units and supports reverse playback. `Rng` reproduces Kagura's seeded xorshift32 sequence for game logic and replay.

```blood
let clock = game_loop.Clock {}
let step = clock.advance(25.0)
assert step.updates == 1
let buttons = game_loop.Buttons.new()
buttons.update([32])
assert buttons.just_pressed(32)
let rng = game_loop.Rng.new(1)
assert rng.below(1000) == 488
```

## Using the package

```sh
blood pkg add github:mizchi/blood_libs@game_loop-v0.1.2 --path pkgs/game_loop
```

In this workspace add `Dep { name: "game_loop" }` to your package's `deps`. Run `blood test pkgs/game_loop` from the repository root with Blood 0.0.25.

Adapted from the [Blood experiment](https://github.com/mizchi/gamedesign/tree/main/experiments/blood/kagura) for [Kagura](https://github.com/mizchi/kagura).

`Clock.pace` follows Kagura's update scheduling and carries small timing deviations between frames. `PressLatch` retains quick taps between updates. `Bindings` maps keyboard, pointer and gamepad buttons to action IDs. Schedule parallel tweens with `Track.add`, append a segment after all channels with `append` and seek with `sample`.
