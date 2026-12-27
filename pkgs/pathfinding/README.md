# pathfinding

A* paths, weighted reachability and line traversal on rectangular grids.

Cells are numbered by row, starting at zero in the top left. Reuse a `Pathfinder` across searches to retain its scratch buffers. `find` moves in four directions and includes both endpoints. It returns `None` for an invalid, blocked or unreachable endpoint.

`spread` takes a budget, a step list and a callback returning a small positive integer cost or `None` for blocked cells. The bucket queue grows with the largest step cost. `Reach.path` excludes the start. `walk_line` visits only intermediate cells and stops when the visitor returns false.

```blood
let grid = pathfinding.Grid2D.new(3, 2)
let finder = pathfinding.Pathfinder.new()
let path = finder.find(grid, 0, 2, { cell => cell != 1 })
assert (path ?? []) == [0, 3, 4, 5, 2]
let reach = grid.spread(0, pathfinding.FOUR, 2, { _ => .Some(1) })
assert reach.contains(4) && !reach.contains(5)
```

## Using the package

```sh
blood pkg add github:mizchi/blood_libs@pathfinding-v0.1.2 --path pkgs/pathfinding
```

In this workspace add `Dep { name: "pathfinding" }` to your package's `deps`. Run `blood test pkgs/pathfinding` from the repository root with Blood 0.0.25.

Adapted from the [Blood experiment](https://github.com/mizchi/gamedesign/tree/main/experiments/blood/kagura) for [Kagura](https://github.com/mizchi/kagura).
