# gltf_render

Call `gltf_render.upload(model, mut renderer, mut gpu, mut stage)?` once after loading a [GLB](../gltf). It decodes embedded PNG base colors, uploads each referenced image once and registers all parts with [wgpu_render](../wgpu_render). Keep the returned IDs for `model.place` on each frame. Only UV set zero and the renderer's default sampler are supported. Use the same renderer, scenery and stage for the lifetime of these IDs.

See the [offscreen viewer](../../tests/game/model) or run `just gltf-demo engine/assets/tidegate.glb`.
