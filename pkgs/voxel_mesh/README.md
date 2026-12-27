# voxel_mesh

Build a surface mesh and collision boxes from the same dense grid. The package is written in Blood and has no native dependencies. Add `Dep { name: "voxel_mesh" }` in this workspace.

```blood
let cells = [1u8, 1, 2, 0]
let faces: Vec<voxel_mesh.Quad> = []
let boxes: Vec<voxel_mesh.Solid> = []
assert voxel_mesh.build(cells, [4, 1, 1], mut faces)
assert voxel_mesh.solids(cells, [4, 1, 1], mut boxes)
assert faces.len() == 10 && boxes.len() == 1
```

Each axis has length 1 through 255. Address a cell at `x + size[0] * (y + size[1] * z)`. Zero is empty and 1 through 255 are opaque material IDs. Both functions clear the supplied output before starting and return false for invalid dimensions or length. An empty volume is valid.

- `build` removes hidden faces even between distinct materials. It greedily merges visible cells of the same material into rectangles. For a normal axis `a` the coordinates `u` and `v` follow axes `(a+1)%3` and `(a+2)%3`. Use `plane` on the normal axis. For a positive face, walk the four corners in the order `(u,v)`, `(u+width,v)`, `(u+width,v+height)`, `(u,v+height)`. Reverse the winding for negative faces.
- `solids` greedily grows each remaining box along X, then Y, then Z. It ignores material changes and partitions the occupied cells into non-overlapping boxes, keeping air pockets open. The result is deterministic and may use more boxes than the minimum.

See the [Wasm bridge](../../engine/voxel_api.blood) and [Tidegate Studio](../../engine#tidegate-studio). Run `blood test --frozen pkgs/voxel_mesh --engine native` for the non-cubic cases and exhaustive 2 × 2 × 2 coverage checks.
