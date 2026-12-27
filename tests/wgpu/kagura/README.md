# Kagura and Blood on the same sprites

Run from the blood_libs root with a local checkout of [Kagura](https://github.com/mizchi/kagura).

```sh
just wgpu-compare ../kagura
just wgpu-compare ../kagura --rounds 1
```

The runner uses the Kagura checkout's committed HEAD and the current Blood packages. It builds in a temporary directory, leaving the Kagura checkout unchanged. The MoonBit fixture uses the native renderer's internal API, so changes to that API can require updating the fixture. The first build may download MoonBit packages. Update the local registry with `moon update` if the pinned dependencies are missing.

Use Linux x86_64 with Python 3, Git, tar, MoonBit, Node, Clang, Blood 0.0.25, the [wgpu SDK](../../../pkgs/wgpu) and [GLFW with X11](../../../pkgs/wgpu_glfw). Kagura also links against ALSA and the X11 extensions Xrandr, Xi, Xcursor, Xinerama and Xxf86vm. Unset `DISPLAY` to use Xvfb with xauth. Kagura needs a hidden window for device initialization. To repeat the software Vulkan run, set `VK_ICD_FILENAMES` to your Mesa lavapipe ICD JSON file.

## Workloads

Both programs draw 10,000 sprites in alternating image order into a persistent 1920 × 1080 RGBA8 texture. The small case uses the same 2 × 2 sprites and grid as `just wgpu-bench`. The moving case recomputes integer positions every frame for two 8 × 8 pixel patterns with transparent backgrounds. Overlapping sprites retain submission order.

| Mode | Kagura | Blood |
|---|---|---|
| separate | Individual commands using two images | Two image IDs with automatic packing disabled |
| atlas | Individual commands using two regions of one page | Two regions of one page with automatic packing disabled |
| bulk | One command with mixed UVs, a reusable vertex array and a static quad index pattern | — |
| auto | — | Two image IDs with the renderer's default automatic packing |

The [MoonBit fixture](sprites_wbtest.mbt) calls Kagura's `new_atlas_quad_draw_command` and `runtime_record_draw` directly for the first two modes. The bulk case writes all positions and UVs into a single `new_draw_triangles_command` each frame. All three call the native renderer's `prepare` and `encode` functions. The [Blood fixture](main.blood) uses `Canvas.sprite` and `Renderer.render` in all three modes. Texture setup and manual packing occur before measurement.

## Measurement

The runner links the same wgpu-native static library into both executables and checks the Vulkan adapter names. It builds MoonBit native release with Clang `-O3` and Blood with `--opt 3`. Renderers alternate execution order each round. Each mode warms up for five frames, then contributes 25 samples per round. Four rounds give 100 samples per row. Frames 5 and 29 are read back outside the timed sections. A different pixel, an unexpected draw count or an incomplete sample set fails the run.

- **Build** covers frame setup, position calculations and command construction.
- **Submit** covers preparation, buffer writes, encoding and queue submission.
- **CPU** is elapsed time from frame start through submission. **Wait** measures the subsequent blocking device poll.
- **Total** includes the wait. This measures latency with one frame in flight. The benchmark excludes window presentation, screenshot copies and image downloads. It does not measure pipelined game FPS.

The summary reports medians in milliseconds and the 95th percentile of total time. Each statistic is computed from individual frames. The runner saves the raw samples in `dist/wgpu/kagura.csv` and, when FFmpeg is available, a matching frame in `dist/wgpu/kagura.png`.

## Reference run

Tested [Kagura 5c487c91](https://github.com/mizchi/kagura/commit/5c487c91f1873e291cd1dea79a8ebf65383ef2c2) and [blood_libs 2200cc1](https://github.com/mizchi/blood_libs/commit/2200cc1e0e3c4290ceb7fb0dc85c991e017fd427) with MoonBit v1.0.0-rc3+59b6157b9, Clang 18.1.3, Blood 0.0.25 and wgpu-native v29.0.1.1. Both used Mesa llvmpipe (LLVM 20.1.2, Vulkan) on Linux x86_64, AMD Ryzen 7 7700. This is software rendering. Hardware GPU timings may differ.

All 96 captured frames matched across equivalent cases. Times below are milliseconds from a four-round run of the comparison command, 100 observations per row.

| Sprite | Engine | Mode | Draws | Build | Submit | CPU | Wait | Total | Total p95 |
|---|---|---|---:|---:|---:|---:|---:|---:|---:|
| 2 × 2 | Kagura | separate | 10,000 | 1.791 | 3.926 | 5.773 | 61.266 | 67.609 | 78.540 |
| 2 × 2 | Kagura | atlas | 1 | 1.800 | 0.284 | 2.071 | 2.791 | 5.012 | 6.343 |
| 2 × 2 | Kagura | bulk | 1 | 0.251 | 0.248 | 0.498 | 2.667 | 3.243 | 3.942 |
| 2 × 2 | Blood | separate | 10,000 | 0.071 | 1.771 | 1.844 | 65.597 | 67.646 | 95.950 |
| 2 × 2 | Blood | atlas | 1 | 0.050 | 0.133 | 0.186 | 2.129 | 2.316 | 2.951 |
| 2 × 2 | Blood | auto | 1 | 0.071 | 0.250 | 0.328 | 2.497 | 2.845 | 3.595 |
| 8 × 8 | Kagura | separate | 10,000 | 1.775 | 4.250 | 6.150 | 72.365 | 78.398 | 90.976 |
| 8 × 8 | Kagura | atlas | 1 | 2.119 | 0.274 | 2.360 | 4.050 | 6.526 | 8.316 |
| 8 × 8 | Kagura | bulk | 1 | 0.271 | 0.245 | 0.535 | 3.805 | 4.374 | 5.636 |
| 8 × 8 | Blood | separate | 10,000 | 0.077 | 1.820 | 1.888 | 105.151 | 107.006 | 131.230 |
| 8 × 8 | Blood | atlas | 1 | 0.073 | 0.172 | 0.240 | 3.434 | 3.692 | 5.479 |
| 8 × 8 | Blood | auto | 1 | 0.080 | 0.256 | 0.334 | 4.053 | 4.370 | 7.804 |

For moving sprites, Blood's automatic packing and Kagura's single mixed-UV command both took about 4.37 ms through completion. Time to submit was 0.334 ms and 0.535 ms respectively. The manually packed Blood case had the lowest median total in both scenes.

The 10,000-draw path was sensitive to host load. In a separate four-round run with the same fixtures, the moving case took 77.11 ms for Kagura and 48.95 ms for Blood. Their ordering reversed in the table above. Batching improved both consistently. The earlier run measured 3.57 ms for Kagura bulk, 3.67 ms for Blood automatic packing and 3.19 ms for Blood manual packing.
