# ecs

Entities, component storage, queries, tags and movement systems.

Entity IDs increase monotonically and survive compaction. Destroyed entities drop out of queries immediately. `compact` clears their component masks.

Use `World.sync_from_physics` with a lookup from an integer body ID to `Some((x, y, angle))` in radians or `None` for missing bodies. It preserves the position along z and works with any physics engine.

```blood
let world = ecs.World.new()
let id = world.spawn_at(ecs.Transform {})
world.set_velocity(id, ecs.Vec3 { x: 4.0 })
world.move_all(0.5)
assert (world.transform(id) ?? ecs.Transform {}).position.x == 2.0
world.add_tag(id, ecs.PLAYER)
assert world.entities_with_tag(ecs.PLAYER) == [id]
```

## Using the package

```sh
blood pkg add github:mizchi/blood_libs@ecs-v0.1.0 --path pkgs/ecs
```

In this workspace add `Dep { name: "ecs" }` to your package's `deps`. Run `blood test pkgs/ecs` from the repository root with Blood 0.0.26.

Adapted from the [Blood experiment](https://github.com/mizchi/gamedesign/tree/main/experiments/blood/kagura) for [Kagura](https://github.com/mizchi/kagura).
