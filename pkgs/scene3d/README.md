# scene3d

Procedural meshes, skeletal animation, inverse kinematics, particles and scene culling.

Build geometry with `scene3d.mesh` and animate rigs with `scene3d.anim3d`. `Stage` groups instances by visibility to the camera and shadow map for a renderer to consume. The application supplies the GPU backend. This package uses [geom3d](../geom3d) for transforms, [raster2d](../raster2d) for colors and [game_loop](../game_loop) for animation time.

```blood
let cube = scene3d.mesh.cube(1.0)
assert cube.vertex_count() == 24
assert cube.triangle_count() == 12
let stage = scene3d.Stage.new()
let model = stage.add(cube)
assert model == 0
```

## Using the package

```sh
blood pkg add github:mizchi/blood_libs@scene3d-v0.1.1 --path pkgs/scene3d
```

In this workspace add `Dep { name: "scene3d" }` to your package's `deps`. Run `blood test pkgs/scene3d` from the repository root with Blood 0.0.25.

Adapted from the [Blood experiment](https://github.com/mizchi/gamedesign/tree/main/experiments/blood/kagura) for [Kagura](https://github.com/mizchi/kagura).
