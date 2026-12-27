# render_graph

Plan single-output texture passes before allocating GPU resources. Pass indices are logical texture versions. Each entry in `reads` is the index of its producer. The compiler orders the passes, rejects missing dependencies and cycles, and assigns physical texture slots.

```blood
let t = render_graph.Texture { width: 640, height: 360, format: 1 }
let plan = render_graph.compile([
    render_graph.Pass { target: t, reads: [] },
    render_graph.Pass { target: t, reads: [0] },
    render_graph.Pass { target: t, reads: [1] }
])?
assert plan.textures.len() == 2
assert plan.slots[0] == plan.slots[2]
```

Allocate one texture for each entry of `plan.textures` and issue passes in `plan.order`. An allocation is reusable after its last reader completes, including all branches that read that version. Width, height, format, usage and sample count must match. Set `external: true` for views owned by the application and supply those views when a slot equals `EXTERNAL`.

See [wgpu_render](../wgpu_render/post.blood) for the HDR, depth, bloom and FXAA implementation. It rebuilds the plan on a target or effect configuration change.
