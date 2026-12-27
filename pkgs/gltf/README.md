# gltf

Read a GLB with `read_glb(bytes)?` or supply JSON and buffer 0 to `read(json, bytes)?`. The reader performs no file or network access. Register each part's mesh with `wgpu_render.Scenery.add` once, retaining the IDs in order. After `stage.begin`, call `model.sample(.Some(0), seconds)?` and `model.place(mut stage, ids[..], root)?`. Times clamp to the keys. Pass `.None` to restore the initial pose. See the [offscreen example](../../tests/game/model/main.blood).

The glTF 2.0 subset reads one buffer, the default scene, triangle lists, float positions, normals and UVs, unsigned indices, base color, metallic and roughness factors. Missing normals are generated. Skins support up to 256 joints and four float weights per vertex. Translation, rotation and scale channels support STEP and LINEAR interpolation.

Use `model.clip_index(name)` to look up the first matching named animation. `model.nodes` lists the default scene in parent-first order, including empty nodes, names, local rest transforms and extras. Set a node's `visible` flag to control its own mesh. Use `model.set_world(index, matrix)` to override a single node's world transform without moving its children. Use `model.set_world_position(index, position)` to move the node while retaining its rotation and scale. The next `sample` replaces the override. See [gltf_prefab](../gltf_prefab) for scene instantiation.

The reader resolves embedded base color images on UV set zero. `part.image` indexes `model.images`, which retains encoded bytes for referenced images. [gltf_render](../gltf_render) uploads PNG textures to wgpu. External images, morph targets, sparse accessors, normalized integer attributes, compression and cubic splines are outside this subset. Use `just gltf-demo path.glb` for the initial pose or pass a time in seconds for clip zero. The example uses a fixed camera for the Kagura test models.

Sampling updates active and previous animation targets, overridden nodes and affected descendants in parent-first order. `pose_matrix` exposes an active scene node's current world transform. `place_node` submits one candidate in model space for use with an external spatial index.
