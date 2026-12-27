# autograd_accelerate

Optional matrix products of Apple's Accelerate for [autograd](../autograd). On other systems it falls back to the products in Blood, so code that provides it still runs there.

## Use

Add `Dep { name: "autograd_accelerate", caps: [.Scheduler], allow_ffi: true }` alongside `Dep { name: "autograd", caps: [.Scheduler] }`, and provide the two layers at `main` or a test in place of `autograd.Portable`.

```blood
provide { autograd_accelerate.Native, autograd_accelerate.Accelerate } {
    let t = autograd.Tape.new()
    // ...
}
```

`autograd_accelerate.available()` tells whether the products go to Accelerate. The layer calls `cblas_sgemm` for row-major FP32 matrices, which is what PyTorch uses on macOS. It trains the models of `just charlm` [1.6 to 2.5 times as fast](../autograd#speed). The results differ from those in Blood only by rounding.

Run `blood test pkgs/autograd_accelerate --engine native`.
