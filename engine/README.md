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

## Author a level

Use a single GLB with a default scene, triangle meshes and embedded PNG base colors. The world is Y-up with one unit per metre. The camera looks toward negative Z. Set the string property `kagura_kind` on the relevant nodes. All untagged meshes remain scenery.

| Value | Behavior |
| --- | --- |
| `player_spawn` | Exactly one node. Place its origin at the player's feet. |
| `solid` | Walkable floor, step, slope or wall. |
| `pickup` | Disappears when touched. All pickups count toward the gate. |
| `door` | Blocks movement until all pickups are collected. |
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

[Level rules](level.blood), [camera, character and HUD](draw.blood), [window and screenshot commands](main.blood) and the two authoring tools live here. The reusable pieces are in [gltf](../pkgs/gltf), [gltf_prefab](../pkgs/gltf_prefab), [prefab](../pkgs/prefab), [collision3d](../pkgs/collision3d), [character3d](../pkgs/character3d), [trigger](../pkgs/trigger), [gltf_render](../pkgs/gltf_render) and [game_app](../pkgs/game_app).
