# metal_mps

Matrix products, Gaussian blur and image scaling with the kernels that Apple tunes for each of its GPUs (Metal Performance Shaders).

Covers these kernels of the Rust crate [`objc2-metal-performance-shaders`](https://crates.io/crates/objc2-metal-performance-shaders) 0.3.2, on top of [`metal`](../metal). Written for [Blood](https://blood-lang.org/) 0.0.25.

```sh
blood pkg add github:mizchi/blood_libs@metal_mps-v0.1.3 --path pkgs/metal_mps
```

Add both `metal` and `metal_mps` with `allow_ffi: true`.

```blood
provide { metal.Gpu, metal_mps.Mps } {
    let device = metal.Device.system_default()?
    defer device.close()
    let queue = device.queue()?
    defer queue.close()
    let a = device.buffer_f32([1.0f32, 2.0, 3.0, 4.0])?
    defer a.close()
    let c = device.buffer(16)?
    defer c.close()
    let product = metal_mps.MatMul.new(device, 2, 2, 2)?
    defer product.close()

    let square = metal_mps.Layout.dense(2, 2)
    let commands = queue.commands()?
    product.encode(mut commands, a, square, a, square, c, square)
    let _ = commands.run()?

    let out = [0.0f32, 0.0, 0.0, 0.0]
    c.read_f32(0, mut out)?
    assert out == [7.0f32, 10.0, 15.0, 22.0]
}
```

- `MatMul` computes C ← αAB + βC in FP32, with row strides, offsets and transposed inputs. A matrix that does not fit its buffer makes `commit` fail.
- `ImageFilter.gaussian_blur` and `ImageFilter.resize` (Lanczos or bilinear) read one texture and write another, which has to be created with `write: true`.

## Speed

The same products as [`blas_wgpu`](../blas_wgpu), which runs its own WGSL shader. Medians of 21 alternating calls in milliseconds on an Apple M3 Pro, Blood 0.0.25, `--opt 3`, square matrices. All results equal those of the CPU `blas`. The first two columns include copying in and out.

| n | `blas_wgpu` | `metal_mps` | `metal_mps`, GPU time only |
| ---: | ---: | ---: | ---: |
| 128 | 1.03 | 0.57 | 0.02 |
| 257 | 0.74 | 0.38 | 0.06 |
| 512 | 1.49 | 0.64 | 0.25 |
| 1024 | 3.54 | 1.25 | 0.62 |
| 2048 | 11.48 | 4.84 | 3.23 |

`just metal-bench` repeats the measurement and `just metal-test` runs the tests. Times below 1 ms vary between runs.

## Licence

MIT. See [LICENSE](LICENSE). No code was taken from the crate.
