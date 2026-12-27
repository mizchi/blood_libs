# gltf

Read a GLB with `read_glb(bytes)?` or supply JSON and buffer 0 to `read(json, bytes)?`. The reader performs no file or network access. Register each part's mesh with `wgpu_render.Scenery.add` once, retaining the IDs in order. After `stage.begin`, call `model.sample(.Some(0), seconds)?` and `model.place(mut stage, ids[..], root)?`. Times clamp to the keys. Pass `.None` to restore the initial pose. See the [offscreen example](../../tests/game/model/main.blood).

The glTF 2.0 subset reads one buffer, the default scene, triangle lists, float positions, normals and UVs, unsigned indices, base color, metallic and roughness factors. Missing normals are generated. Skins support up to 256 joints and four float weights per vertex. Translation, rotation and scale channels support STEP and LINEAR interpolation.

Textures, morph targets, sparse accessors, normalized integer attributes, compression and cubic splines are outside this subset. Use `just gltf-demo path.glb` for the initial pose or pass a time in seconds for clip zero. The example uses a fixed camera for the Kagura test models.
