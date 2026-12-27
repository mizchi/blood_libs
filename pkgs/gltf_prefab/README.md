# gltf_prefab

`pack(model)` converts the active [glTF](../gltf) rest pose into a [prefab](../prefab). The indices match `model.nodes`. Object-valued extras become per-node properties. Empty nodes are retained.

`box_transform(model, i, instance.world[i])?` maps a centered unit cube onto the node's local mesh bounds in world space. Empty markers use the node's transform. Pass the result to `collision3d.Box.transformed` for oriented collision proxies. See [Tidegate](../../engine/level.blood).
