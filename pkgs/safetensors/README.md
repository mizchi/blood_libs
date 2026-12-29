# safetensors

Reads and writes [safetensors](https://github.com/huggingface/safetensors), the format in which Hugging Face and PyTorch exchange the weights of models.

After the Rust crate [`safetensors`](https://crates.io/crates/safetensors) 0.8.0. Written for [Blood](https://blood-lang.org/) 0.0.26.

```sh
blood pkg add github:mizchi/blood_libs@safetensors-v0.1.4 --path pkgs/safetensors
```

```blood
let w = safetensors.Writer.new()
w.push_f32("layer.weight", [2, 2], [1.0f32, 2.0, 3.0, 4.0])?
let file = w.finish()

let header = safetensors.parse(file)?
let t = header.find("layer.weight")?
assert t.shape == [2, 2]
assert t.to_f32(file)? == [1.0f32, 2.0, 3.0, 4.0]
```

- `parse` checks the whole header before it returns, by the rules of the crate: tensors must follow each other without gaps, and shapes must match the number of bytes. It refuses a name that occurs twice.
- `Info.bytes` borrows the data of a tensor. `Info.to_f32` converts F32, F16 and BF16.
- `Writer` gives the same bytes as the original for the same tensors, which a test checks with a file from Python.

## Differences from the crate

The complex type, the FP8 types and those smaller than a byte are refused with `Error.Dtype`. There is no slicing of tensors.

## Licence

Apache-2.0, as the original. See [LICENSE](LICENSE).
