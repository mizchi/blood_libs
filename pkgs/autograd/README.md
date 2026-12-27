# autograd

Trains small models on the CPU: reverse-mode differentiation of FP32 matrices, the two kinds of layer of Qwen3.5 (Gated DeltaNet and softmax attention), and the Muon and AdamW optimizers.

Written here, for [Blood](https://blood-lang.org/) 0.0.25. The products come from [`blas`](../blas).

```sh
blood pkg add github:mizchi/blood_libs@autograd-v0.1.0 --path pkgs/autograd
```

Add `blas` and `autograd` with `--caps Scheduler`, which `blas` asks for because of its parallel routines. Training itself runs without a task pool.

```blood
// Learn y = 2x.
let w = autograd.Tensor.filled(1, 1, 0.0)
let x = autograd.Tensor.new(3, 1, [1.0f32, 2.0, 3.0])
let minus_y = autograd.Tensor.new(3, 1, [-2.0f32, -4.0, -6.0])
let adam = autograd.AdamW.new(0.1)
let tape = autograd.Tape.new()
for _ in 0..200u64 {
    tape.clear()
    let weight = tape.leaf(w)
    let input = tape.leaf(x)
    let target = tape.leaf(minus_y)
    let guess = tape.linear(input, weight)
    let off = tape.add(guess, target)
    let squares = tape.mul(off, off)
    tape.pull(squares, [1.0f32, 1.0, 1.0])
    adam.step(0, mut w, tape.grad(weight))
}
assert (w.data[0] - 2.0).abs() < 0.01
```

## What is in it

| | |
| --- | --- |
| Operations | Products, sums, element products with repetition, SiLU, sigmoid, softplus, exp, RMS normalization, picking rows and columns, causal convolution, cross entropy |
| `Tape.delta_rule` | Linear attention through a memory that forgets at a learned rate and replaces the value under a key |
| `Tape.attention`, `Tape.rope` | Softmax attention over the past, with shared key and value heads, and rotary positions |
| `Tape.layer`, `Tape.attention_layer` | The Gated DeltaNet and the softmax decoder layers of [Qwen3.5](https://huggingface.co/Qwen/Qwen3.5-0.8B), with the names of its checkpoints |
| Optimizers | [Muon](https://kellerjordan.github.io/posts/muon/) for the matrices inside a network, AdamW for the rest |

## Why the delta rule

Linear attention keeps a memory of fixed size instead of all past tokens. The plain form only adds to it, so a key that is written again returns a mix of its values. [Gated DeltaNet](https://arxiv.org/abs/2412.06464) replaces the old value.

`just recall` shows this. It trains four one-layer models (64 columns, 4 heads) on sequences that write 24 random values under 8 keys and then ask 8 times for the latest one. The answer cannot be learned by heart, because every sequence has new values. The table has the share of right answers after 300 steps, over 2,048 questions that were not in the training. It is the mean of three seeds.

| Memory | Written once, Muon | Written again, Muon | Written once, AdamW | Written again, AdamW |
| --- | ---: | ---: | ---: | ---: |
| Gated DeltaNet | 99.8% | 99.9% | 100.0% | 100.0% |
| DeltaNet, without decay | 100.0% | 100.0% | 100.0% | 100.0% |
| Decay only | 87.2% | 96.4% | 87.2% | 94.7% |
| Plain linear attention | 98.3% | 37.1% | 99.5% | 38.8% |

Guessing gives 6.3%. The task is too short to need the decay, and too small to tell the optimizers apart. Training all four at once took 10 to 40 seconds on an Apple M3 Pro that was also doing other work.

## Mixing both kinds of attention

Qwen3.5 puts one softmax layer after every three Gated DeltaNet layers. `just charlm` trains such a stack of four layers to predict the next character of the documents of this repository (about 51,000 characters), next to stacks of only one kind. The table is for text that was not in the training, after 400 steps with Muon, as the mean of three seeds. Lower is better.

| Layers | Parameters | Bits per character |
| --- | ---: | ---: |
| 3 linear + 1 softmax | 192,936 | 2.59 |
| 4 linear | 198,304 | 2.61 |
| 4 softmax | 176,832 | 2.55 |

The three are about equally good here. Windows of 64 characters are too short to show what linear attention is for, a memory that does not grow with the text. The models are also still weak: counting which character follows the last two gives 2.89 bits, and the last three 2.42. The first model writes text like this:

> The callers a stray all it the calls of the move the rare compilers and the program was 1.9 to 1.1.1 times as long.

It takes 1 to 1.5 minutes on an Apple M3 Pro. `just charlm FILE...` learns from other files.

## Compared with PyTorch

- The outputs of both kinds of layer and all of their gradients match `Qwen3_5DecoderLayer` of transformers 5.27.1 to within 1e-5 of the largest number in each.
- Three steps of both optimizers match `torch.optim` 2.16.0 to within 1e-5. PyTorch rounds to bfloat16 inside Muon. This package uses FP32, and so does the reference it was compared with.
- `just recall-check` loads weights trained in Blood into transformers. The scores differed by 1.2e-6 of the largest one, and all 256 answers were the same.

`python tests/autograd/fixtures.py` writes the expected values again. Both scripts need [these versions](../../tests/autograd/requirements.txt).

## Limits

Only matrices, FP32 and one thread per tape. `delta_rule` keeps the memory of every step for the way back, which takes `rows × columns² / heads × 8` bytes. Attention keeps no keys and values between calls, so writing text runs the whole window again for each character.

## Licence

MIT. See [LICENSE](LICENSE).
