# mesh_edit

Edit indexed triangles and quads in Blood. The package uses [geom3d](../geom3d) and requires no host capabilities.

```blood
let m = mesh_edit.Mesh {
    points: [geom3d.Vec3.zero(), geom3d.Vec3.unit_x(), geom3d.Vec3.unit_y()],
    faces: [[0, 1, 2, 2]]
}
let raised = mesh_edit.edit(move m, .Extrude(0, 0.5))
```

Each face stores four zero-based indices in counterclockwise order. Repeat the last index of a triangle. A quad uses the diagonal from corner 0 to corner 2.

`edit` consumes a candidate mesh and returns `.None` on invalid input or output. Keep the previous mesh if you need undo.

| Operation | Effect |
| --- | --- |
| `.Check` | Validate coordinates, indices, nonzero triangle areas and agreement between the two normals of a quad. |
| `.Extrude(i, d)` | Move the cap of face `i` by positive distance `d` along the first triangle's normal. Keep its face index and append side quads. |
| `.Split(i)` | Add the mean of the corners and build a triangle fan. The first triangle replaces face `i`. |
| `.MirrorX` | Reflect the mesh about x = 0 and reverse winding, preserving quad diagonals. |

Validation is local to each face. It does not test for self-intersection or manifold topology. [Tidegate Studio's Wasm adapter](../../engine/mesh_api.blood) limits each mesh to 4,096 points and 4,096 faces.

Run `blood test --frozen pkgs/mesh_edit --engine native` from the workspace root.
