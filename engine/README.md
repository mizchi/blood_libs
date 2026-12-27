# Tidegate

A playable third-person game in Blood. The level is a Blender-authored GLB. A second fixture comes from Godot. The same loader, collision system and fixed update run both.

![Tidegate at the start of the crossing](assets/tidegate.png)

## Run

The game runs on Apple silicon Macs and Linux x86_64. On Linux, first install [GLFW and X11](../pkgs/wgpu_glfw). Run these commands from the repository root. The included GLBs are ready to play. Blender and Godot are only needed when editing the scenes.

```sh
just engine
just engine engine/tests/room.glb
just engine-shot 0
just engine-shot 250
just engine-test
just engine-smoke
```

WASD or arrows move, Space jumps, R resets and Escape exits. Collect all three sunstones and cross the open gate. Falling into the sea resets the run.

`just engine-shot [tick] [path.glb]` writes `dist/wgpu/tidegate.png` at a replay tick from 0 to 600. The [replay](replay.blood) uses the same inputs and drawing code as live play. `just engine-test` checks the packages, the blocked and successful paths, respawning, the Godot room and offscreen rendering. `just engine-smoke` runs a short window session. On Linux it uses Xvfb if DISPLAY is unset.

## Browser and Cloudflare Workers

[Play Tidegate on Cloudflare Workers](https://tidegate-blood.mizchi.workers.dev/)

The browser requires WebGPU on HTTPS or localhost. The [Wasm entry points](web_api.blood) run the same Blood game, GLB loader, camera and [wgpu renderer](../pkgs/wgpu_render) as the native version. Both builds call `Game.scene` and use the same WGSL for shadows, materials and sky. The [WebGPU bindings](../pkgs/wgpu/browser.mjs) forward the renderer's calls to the browser. JavaScript also owns the canvas, controls and HTML HUD.

Use WASD or the arrow keys to move, Space to jump, R to restart and P or Escape to pause. Touch screens have a movement pad and a jump button.

Install Blood, Node.js 22.12+ and `wasm-ld` (from LLVM lld or the stable Rust toolchain). Set `BLOOD_WASM_LD` to override the linker. From the repository root, run

```sh
npm --prefix engine/web ci
just engine-web
npm --prefix engine/web run dev
```

Open the local URL printed by Wrangler. `just engine-web` builds into `dist/tidegate/` and runs a headless replay against the compiled Wasm, including a blocked gate, a win and a fall into the sea.

To check GPU rendering in Chromium, install the dependencies in `.e2e` with `pnpm --dir .e2e install --frozen-lockfile` and install its Chromium with `pnpm --dir .e2e exec playwright install chromium`. While the local server is running, pass its URL to `node .e2e/tidegate.mjs http://127.0.0.1:8787/`. This uses SwiftShader for repeatable testing, checks both render passes and plays through the gate. To compare the initial scene with the native renderer, run `just engine-shot 0` and append `dist/wgpu/tidegate.png` after the URL. The comparison excludes both HUDs.

After authenticating Wrangler for the intended account, run `just engine-deploy` to rebuild, test and publish the game to the `tidegate-blood` Worker. [Wrangler](web/wrangler.jsonc) serves only the static files in `dist/tidegate/`. Gameplay and state stay in the browser.

## Tidegate Studio

Model objects, arrange a playable level and test it in the browser. Use the same build prerequisites as [the game](#browser-and-cloudflare-workers) plus Python 3 for the local server.

```sh
npm --prefix engine/web ci
just engine-studio
```

Open [Studio on localhost](http://127.0.0.1:8787/studio.html). The editor uses WebGL 2. Playtest uses WebGPU. Both use Blood compiled to Wasm. The [voxel_mesh package](../pkgs/voxel_mesh) builds the visible rectangles and collision boxes. The viewport uses a separate camera and lighting so you can edit without starting a game.

| Action | Controls |
| --- | --- |
| Add a voxel | Press A and click a face or the floor inside the outlined grid. |
| Remove, paint, pick a color | Press E, P or I and click a voxel. Picking switches to Paint. |
| Orbit, pan, zoom, reset view | Drag, Shift-drag, scroll, F. Orbit below the grid to edit the underside. |
| Repeat edits on the opposite side | Turn on Mirror X. The middle plane is between columns 9 and 10. |
| Undo or redo | Ctrl/Cmd Z or Ctrl/Cmd Shift Z. Up to 80 edits in the current page. |
| Change a material | Select one of 24 swatches and use Edit color. This changes every voxel using the swatch. |

The editor starts with a lighthouse. Each voxel is 25 cm wide. All voxel objects share the grid in **Voxels**. **File → New empty model** starts a fresh grid with the default course. **File → New level** starts with just a floor, spawn and exit.

### Build a course

1. In **Scene**, choose an object type and click **+ Add**. Add a Sunstone, Gate and Enemy. Touching the stationary enemy resets the run. A level needs exactly one Spawn and at least one Exit. With no sunstones the gate starts open.
2. Pick an object in the viewport or tree. Ctrl/Cmd-click to select several. Press G, R or S and drag an axis to move, rotate or scale. Snap steps are 0.25 m, 15° and 0.1. Hold Alt for free movement. Escape cancels a drag. Undo treats a drag as one edit.
3. Set names, colors, types and local transforms in the inspector. Use **Parent** to put objects under a Group. Children inherit their parent's transform. Use uniform scale above rotated colliders to avoid shear.
4. **Save selection** stores a prefab including descendants. **Place** creates an independent copy. Each project supports up to 32 prefabs and 256 scene objects.
5. Choose **Playtest** to play the current layout. Collect all the sunstones and reach the exit. Follow the **Studio** link to resume editing.

### Edit polygons

Choose **Mesh → + Add** to create a cube, or select a Polygon in Scene and choose **Edit mesh**. Choose Vertex, Edge or Face, then click a visible surface. Drag an axis or enter a new local center. **Extrude** moves the selected face outward and adds sides. **Split face** builds a fan of triangles. **Mirror mesh on X** reflects the entire object. The [mesh_edit package](../pkgs/mesh_edit) validates these operations. Polygon objects are decorative. Add a Platform for collision.

### Save and export

Edits save to local browser storage. **File → Save project** writes JSON with the grid, palette, scene and prefabs. **Open project** also accepts version 1 voxel projects and adds the default course. Use Blender to edit arbitrary GLBs.

- **Export GLB** writes the voxel model in Voxels, the selected polygon in local coordinates in Mesh or the scene hierarchy without game tags in Scene.
- **File → Export playable GLB** writes the same level used for Playtest, including tagged objects and voxel collision boxes. Run `just engine /path/to/level.glb` to play it natively.

`just engine-web` tests hierarchy, saved projects, mesh operations and game replays. For browser coverage, use the Playwright setup above and run `node .e2e/studio.mjs http://127.0.0.1:8787/`.

### Profile the browser game

Press F3 or use the performance button to toggle frame time, CPU update time, CPU rendering and submission time, draw calls and submitted triangles. Counts include shadow and main passes. GPU time sums the sampled render passes using WebGPU `timestamp-query`. Readback is asynchronous and skips samples while busy. Unsupported devices show `unsupported`. Wasm memory is the current linear memory size of the game instance. JavaScript and GPU allocations are excluded.

## Timing fixed updates

Run `just engine-web` then `just engine-bench`. For a comparison, save a previous build of `dist/tidegate/game.wasm` before rebuilding, then run `just engine-bench /path/to/previous.wasm`. The [benchmark](web/bench.mjs) compares position, pickup counts and win state every tick before timing. It alternates the two builds and reports the median of 11 samples after three warm-ups. Each sample replays the inputs 20 times in batches of up to five ticks.

On a Ryzen 7 7700 under WSL2 with Blood 0.0.25, Node 24.7.0 and `taskset -c 3`, three comparisons against `a5e1829` gave medians of 5.086 and 3.332 µs per tick. This measures simulation and the JS/Wasm boundary. It excludes drawing and GPU work. Decoration transforms are now updated before rendering, so a headless replay skips those writes. In live play multiple fixed updates can share one pose update. The native replay at tick 95 produced the same PNG before and after the changes.

## Scene optimization and benchmarks

`just engine-scene-bench` builds the WebAssembly game, checks its replays and runs both the Node.js and native benchmarks. It requires the native GPU SDK used by `just engine-test`. To measure only the editor after `just engine-web`, run `node engine/web/studio/bench.mjs`. Numbers below are illustrative measurements on a Ryzen 7 7700 under WSL2.

| Workload | Full calculation | Incremental |
| --- | ---: | ---: |
| 2 of 256 local transforms changed | 589 µs | 47 µs |
| 26 transforms changed, 47 world matrices affected | 659 µs | 153 µs |
| All 256 changed | 487 µs | 559 µs |
| Lighthouse voxel edit inside a chunk | 175 µs | 33 µs |
| Lighthouse voxel edit next to one other chunk | 182 µs | 57 µs |

The editor benchmark reports medians of seven samples after warm-up. It covers matrix resolution or Wasm meshing and copying the results. Viewport rendering and JSON storage are excluded. The cache still checks every node, so a full rewrite can be slower. The editor uses eight chunks for interactive updates and whole-grid greedy meshing for exports. Repainting an occupied cell leaves adjacent chunks untouched.

The native benchmark updates one of 4,096 boxes per iteration, then checks both queries against a linear scan. In a 200-iteration run, refitting took 0.25 µs on average. The two BVH queries together took 6.3 µs, compared to 37.9 µs for scanning the boxes. The final queries returned 149 visible boxes and 38 collision candidates. Tidegate builds a separate render index at 64 scene nodes. It tests the union of the camera and shadow frusta and refits moving decorations. Physics keeps the authored collision volumes.

### Optional rendering paths

- Use `?lod` or the native `--lod` flag to generate distance levels for untextured, unskinned single-primitive objects with at least 512 triangles. The switch distances are 30 and 90 world-space bounding radii with a 10% hysteresis band. For a unit sphere at 10, 40 and 120 m the benchmark submits 4,096, 3,432 and 2,830 triangles. It estimates projected displacement from the edge length limits at center depth. The estimate describes vertex movement at that depth.
- Use `?indirect` or native `--indirect` to group at least 128 static instances of a single primitive. The GPU compacts visible instances into separate camera and shadow ranges. GPU batches use the original mesh when both options are on. Skinned meshes, moving decorations, doors and pickups keep CPU placement. The browser checks support and falls back to direct drawing. Native use requires compute and indexed indirect draws.
- To test the browser paths on the local server, run `node .e2e/indirect.mjs http://127.0.0.1:8787/`. It checks frame equality and triangle totals for direct drawing, indirect drawing and a simulated unsupported device. A separate run checks the distant LOD. The overlay includes compute pass timestamps and reads indirect counts asynchronously. SwiftShader verifies correctness. Benchmark on the intended hardware before enabling either option by default.
- `bash tests/wgpu/run.sh headless` checks native indirect arguments and image equality along with render graph output, including resize, MSAA, bloom, SSAO and FXAA.

## Author a level

Use a single GLB with a default scene, triangle meshes and embedded PNG base colors. The world is Y-up with one unit per metre. The camera looks toward negative Z. Set the string property `kagura_kind` on the relevant nodes. All untagged meshes remain scenery.

| Value | Behavior |
| --- | --- |
| `player_spawn` | Exactly one node. Place its origin at the player's feet. |
| `solid` | Walkable floor, step, slope or wall. |
| `pickup` | Disappears when touched. All pickups count toward the gate. |
| `door` | Blocks movement until all pickups are collected. |
| `enemy` | Stationary trigger that resets the run on contact. |
| `exit` | Ends the level when the player enters with all pickups. |

The game uses the union of each tagged mesh's local primitive bounds, transformed with its parent hierarchy. An empty marker represents a centered unit cube before scaling. Use a scaled empty as a separate collision proxy for complex geometry. Put the tag directly on a pickup or door mesh to hide it on activation. Child meshes have their own visibility. Avoid shear and zero thickness. Collision shapes in this demo are built from the rest pose. Unknown tags fail loading.

### Blender

Add Custom Properties to objects or empties and enable **Include → Custom Properties** in the glTF exporter. Choose GLB, +Y Up and PNG textures. The sample generator uses Blender 5.0.1. It clears the scene in its process, so run it from a fresh background instance.

```sh
blender --background --factory-startup --python-exit-code 1 --python engine/tools/tidegate.py
just engine-test
```

### Godot

Add String metadata named `kagura_kind` to nodes in a trusted Godot 4 project. The [exporter](tools/export_scene.gd) copies `kagura_*` metadata to glTF extras. It loads a scene and exports its 3D data. Scripts and physics behavior stay in the source project. Use a MeshInstance3D or a scaled Marker3D for a collision proxy. The [fixture](tests/godot/room.tscn) tests nested coordinates and an exit with no pickups. It was exported with Godot 4.4.1.

```sh
godot --headless --path engine/tests/godot --script "$PWD/engine/tools/export_scene.gd" -- res://room.tscn "$PWD/engine/tests/room.glb"
just engine-test
```

## Code layout

[Level rules](level.blood), [camera, character and HUD](draw.blood), [window and screenshot commands](main.blood) and the authoring tools live here. The reusable pieces are in [gltf](../pkgs/gltf), [gltf_prefab](../pkgs/gltf_prefab), [prefab](../pkgs/prefab), [collision3d](../pkgs/collision3d), [character3d](../pkgs/character3d), [trigger](../pkgs/trigger), [gltf_render](../pkgs/gltf_render) and [game_app](../pkgs/game_app).
