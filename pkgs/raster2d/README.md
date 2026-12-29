# raster2d

CPU rasterizer, sprite batches, texture atlases, tile maps and flipbooks.

Record drawing commands on a `Canvas` between `begin` and `render`. The resulting `screen.pixels` holds row-major RGBA8 pixels with red in the low byte. Reuse the canvas and raster between frames. `Raster.add` registers an image for textured drawing. Atlases use [maxrects](../maxrects) and flipbooks use [game_loop](../game_loop).

```blood
let canvas = raster2d.Canvas.new()
let raster = raster2d.Raster.new(8, 8)
canvas.begin(8, 8, raster2d.BLACK)
canvas.rect(1.0, 1.0, 2.0, 2.0, raster2d.WHITE)
raster.render(canvas)
assert raster.screen.pixels[0] == raster2d.BLACK.bits
assert raster.screen.pixels[9] == raster2d.WHITE.bits
```

## Using the package

```sh
blood pkg add github:mizchi/blood_libs@raster2d-v0.1.4 --path pkgs/raster2d
```

In this workspace add `Dep { name: "raster2d" }` to your package's `deps`. Run `blood test pkgs/raster2d` from the repository root with Blood 0.0.26.

Adapted from the [Blood experiment](https://github.com/mizchi/gamedesign/tree/main/experiments/blood/kagura) for [Kagura](https://github.com/mizchi/kagura).

`Camera2d` follows a target with bounds, zoom and shake. Use `screen` and `world` for coordinate conversion and `visible` for culling. `Particles.new(limit)` bounds the number of live particles. `Button.update` tracks pointer interaction and accepts keyboard activation. See [Lantern Run](../../tests/game/lantern).
