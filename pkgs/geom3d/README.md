# geom3d

3D vectors, quaternions, matrices, transforms, cameras and frustum tests.

The math uses `f64`. `Transform3d.to_mat4` applies scale, rotation and translation in that order. `Mat4.point` returns four homogeneous coordinates. `narrow` takes the first three components, so perspective projection needs a separate divide by w. `Mat4.rows` packs three rows for an affine transform as twelve `f32` values.

```blood
let at = geom3d.Vec3.new(2.0, 3.0, -5.0)
let model = geom3d.Transform3d.placed(at).to_mat4()
assert geom3d.narrow(model.point(geom3d.Vec3.zero())) == at
assert geom3d.narrow(model.inverse().point(at)) == geom3d.Vec3.zero()
```

## Using the package

```sh
blood pkg add github:mizchi/blood_libs@geom3d-v0.1.4 --path pkgs/geom3d
```

In this workspace add `Dep { name: "geom3d" }` to your package's `deps`. Run `blood test pkgs/geom3d` from the repository root with Blood 0.0.26.

Adapted from the [Blood experiment](https://github.com/mizchi/gamedesign/tree/main/experiments/blood/kagura) for [Kagura](https://github.com/mizchi/kagura).
