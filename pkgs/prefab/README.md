# prefab

A versioned, parent-first scene hierarchy with column-major local transforms and JSON properties. Build nodes with `Node.new(name, parent, local)`. Parent indices must precede children. Use `packed.save()?` and `Packed.load(text)?` for JSON. A prefab holds placement and metadata. Meshes and textures stay with the source asset.

`packed.instantiate(root, overrides)?` computes world transforms and copies properties for the instance. Each override addresses a node index and a property key. Later entries take precedence. See the [round-trip test](prefab_tests.blood) and [GLB adapter](../gltf_prefab).
