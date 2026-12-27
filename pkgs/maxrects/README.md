# maxrects

Packs rectangles into a fixed area with the MaxRects best short side fit rule.

Create a bin with integer dimensions. Each successful insertion reserves space and returns the top left corner. The packer keeps the requested orientation. Invalid sizes and rectangles that do not fit return `None` and leave the bin unchanged. For an atlas that also stores pixels, see [raster2d](../raster2d).

```blood
let bin = maxrects.MaxRects.new(8, 4)
assert bin.insert(6, 4) == .Some((0, 0))
assert bin.insert(4, 2) is .None
assert bin.insert(2, 4) == .Some((6, 0))
```

## Using the package

```sh
blood pkg add github:mizchi/blood_libs@maxrects-v0.1.2 --path pkgs/maxrects
```

In this workspace add `Dep { name: "maxrects" }` to your package's `deps`. Run `blood test pkgs/maxrects` from the repository root with Blood 0.0.25.

Adapted from the [Blood experiment](https://github.com/mizchi/gamedesign/tree/main/experiments/blood/kagura) for [Kagura](https://github.com/mizchi/kagura).
