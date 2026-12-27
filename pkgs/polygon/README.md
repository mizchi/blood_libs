# polygon

2D vectors, signed polygon area, containment, segment intersection and triangulation.

List vertices in perimeter order and leave the closing edge implicit. Area is positive when the vertices turn from +x towards +y. Containment uses the even–odd rule. For a simple polygon, `triangulate` returns triples of indices into the original slice and accepts either winding.

```blood
let points = [polygon.Vec2.zero(), polygon.Vec2.new(4.0, 0.0), polygon.Vec2.new(0.0, 3.0)]
assert polygon.polygon_area(points) == 6.0
assert polygon.polygon_contains(points, polygon.Vec2.new(1.0, 1.0))
assert polygon.triangulate(points).len() == 3
```

## Using the package

```sh
blood pkg add github:mizchi/blood_libs@polygon-v0.1.1 --path pkgs/polygon
```

In this workspace add `Dep { name: "polygon" }` to your package's `deps`. Run `blood test pkgs/polygon` from the repository root with Blood 0.0.25.

Adapted from the [Blood experiment](https://github.com/mizchi/gamedesign/tree/main/experiments/blood/kagura) for [Kagura](https://github.com/mizchi/kagura).
