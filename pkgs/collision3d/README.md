# collision3d

Build `World.new(move boxes)` from aligned boxes with positive half extents or oriented boxes from `Box.transformed(matrix, layer)`. The latter transforms a unit cube and rejects shear and degenerate scales. A collider's ID is its original array index. `world.set(id, shape)` refits its bounding tree branch. Layer zero disables the shape.

- `world.ray(start, delta, mask)` casts a finite segment.
- `world.sweep(center, half, delta, mask, ignore)` casts an axis-aligned box. The optional ignored ID is useful for moving platforms. The returned fraction is in [0, 1]. A positive depth indicates initial penetration.
- `world.overlaps(center, half, mask, mut ids)` replaces the result vector with sorted collider IDs.

Queries match when the bitwise intersection of layer and mask is nonzero. Each branch in the bounding volume hierarchy combines the layers of its descendants, so a query can skip disjoint layers and bounds. The continuous separating axis test checks three axes for a world-aligned basis and up to fifteen for an oriented box. See [tests](collision_tests.blood).

`World.visible` takes a camera frustum and an optional second frustum for shadow casters. `World.candidates` returns broad-phase AABB hits. Both write sorted IDs, return the number of visited tree nodes and use the same layer masks and refits as `World.sweep`. Use `World.overlaps` for exact contact with oriented boxes.
