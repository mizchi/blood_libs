# trigger

Keep one `Tracker.new()` per observer. Call `tracker.update(world, center, half, mask)` once per fixed tick with a [collision3d](../collision3d) world and box half extents. The tracker exposes sorted `inside` IDs and an `events` list of `.Enter(id)` and `.Exit(id)` changes. Changing layers also generates transitions on the next update. Each update samples the current overlap. Use a sweep for fast objects that may cross an entire volume between ticks.
