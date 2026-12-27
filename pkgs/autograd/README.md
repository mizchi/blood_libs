# autograd

Trains small models on the CPU: reverse-mode differentiation of FP32 matrices, the two kinds of layer of Qwen3.5 (Gated DeltaNet and softmax attention), and the Muon and AdamW optimizers.

Written here, for [Blood](https://blood-lang.org/) 0.0.25. The matrix products come from [`blas`](../blas), or from Apple's Accelerate through [`autograd_accelerate`](../autograd_accelerate).

```sh
blood pkg add github:mizchi/blood_libs@autograd-v0.1.0 --path pkgs/autograd
```

Add `blas` and `autograd` with `--caps Scheduler`, which `blas` asks for because of its parallel routines. Training itself runs without a task pool.

A function that computes on a tape declares `needs { autograd.Products }`, the service that multiplies matrices. `main` or a test provides `autograd.Portable`, which uses `blas`, or the layer of `autograd_accelerate`.

```blood
// Learn y = 2x.
let w = autograd.Tensor.filled(1, 1, 0.0)
let x = autograd.Tensor.new(3, 1, [1.0f32, 2.0, 3.0])
let minus_y = autograd.Tensor.new(3, 1, [-2.0f32, -4.0, -6.0])
let adam = autograd.AdamW.new(0.1)
let tape = autograd.Tape.new()
provide { autograd.Portable } { for _ in 0..200u64 {
    tape.clear()
    let weight = tape.leaf(w)
    let input = tape.leaf(x)
    let target = tape.leaf(minus_y)
    let guess = tape.linear(input, weight)
    let off = tape.add(guess, target)
    let squares = tape.mul(off, off)
    tape.pull(squares, [1.0f32, 1.0, 1.0])
    adam.step(0, mut w, tape.grad(weight))
} }
assert (w.data[0] - 2.0).abs() < 0.01
```

## What is in it

| | |
| --- | --- |
| Operations | Products, sums, element products with repetition, SiLU, sigmoid, softplus, exp, RMS normalization, picking rows and columns, causal convolution, cross entropy |
| `Tape.delta_rule` | Linear attention through a memory that forgets at a learned rate and replaces the value under a key |
| `Tape.attention`, `Tape.rope` | Softmax attention over the past, with shared key and value heads, and rotary positions |
| `Tape.layer`, `Tape.attention_layer` | The Gated DeltaNet and the softmax decoder layers of [Qwen3.5](https://huggingface.co/Qwen/Qwen3.5-0.8B), with the names of its checkpoints |
| `DeltaState`, `AttentionState` | Run the same layers one step at a time after the training, without a tape |
| `Products`, `Portable` | The service for matrix products and its layer in Blood |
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

Qwen3.5 puts one softmax layer after every three Gated DeltaNet layers. `just charlm` trains such a stack of four layers to predict the next character of the documents of this repository (about 51,000 characters), next to stacks of only one kind. It then reads 5,646 characters that were not in the training, one at a time.

What a layer carries from one character to the next is its memory. That of linear attention has a fixed size. Softmax attention keeps a key and a value for every character and looks at all of them each time. `just charlm --speed` measures this, here in microseconds for one character on an Apple M3 Pro, the faster of two runs:

| Layers | After 64 | After 1,024 | After 16,384 | Memory after 16,384 |
| --- | ---: | ---: | ---: | ---: |
| 3 linear + 1 softmax | 37 | 58 | 578 | 4.2 MB |
| 4 linear | 23 | 23 | 23 | 0.026 MB |
| 4 softmax | 18 | 152 | 2,978 | 16.8 MB |

The next table shows how well the models predict, in bits per character (lower is better). The memory is cleared every 64 or 512 characters, or never. All were trained for 400 steps of 1,024 characters with Muon, and the numbers are the mean of three seeds.

| Layers | Trained on windows of | Cleared every 64 | Every 512 | Never |
| --- | ---: | ---: | ---: | ---: |
| 3 linear + 1 softmax | 64 | 2.58 | 2.60 | 2.65 |
| 4 linear | 64 | 2.61 | 2.55 | 2.54 |
| 4 softmax | 64 | 2.52 | 3.59 | 4.84 |
| 3 linear + 1 softmax | 512 | 2.69 | 2.59 | 2.58 |
| 4 linear | 512 | 2.70 | 2.60 | 2.59 |
| 4 softmax | 512 | 2.92 | 2.80 | 4.07 |

- Within its window, softmax attention is as good as the others or better.
- Past the window it was trained on, the stack of only softmax layers fails, because it meets distances it has never seen. Forgetting the oldest characters would avoid that. Linear attention goes on without such a limit.
- The mix keeps its quality at any length, but its one softmax layer still grows with the text. These texts do not show a gain in quality from that layer.

The models are weak: counting which character follows the last two gives 2.89 bits, and the last three 2.42. This is how the mix writes:

> The callers a stray all it the calls of the move the rare compilers and the program was 1.9 to 1.1.1 times as long.

Training takes 1 to 4 minutes, depending on the window and on what else the machine does. `just charlm --window 512 FILE...` learns from other files.

## Speed

Time for one update of 1,024 characters, which includes the forward pass, the backward pass and both optimizers. The weights and characters are the same in each column, and PyTorch 2.16.0 runs the layers of transformers 5.27.1. Medians of 29 updates on an Apple M3 Pro, in milliseconds. Each Blood model runs on one thread.

| Layers | Window | Blood | Blood, Accelerate | PyTorch, 1 thread | PyTorch, 6 threads | PyTorch, GPU (mps) |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| 3 linear + 1 softmax | 64 | 88 | 20 | 29 | 31 | 18 |
| 4 linear | 64 | 91 | 22 | 34 | 33 | 18 |
| 4 softmax | 64 | 83 | 14 | 14 | 18 | 15 |
| 3 linear + 1 softmax | 512 | 109 | 23 | 38 | 41 | 28 |
| 4 linear | 512 | 91 | 22 | 41 | 45 | 31 |
| 4 softmax | 512 | 163 | 25 | 31 | 24 | 16 |

Blood computes attention as matrix products for each sequence and head, and the operations on elements eight at a time, with an `exp` of its own for eight lanes. Most of the rest of its time goes to matrix products. `just charlm --accelerate` and `just recall --accelerate` give them to `cblas_sgemm` of Apple's Accelerate, as PyTorch does, and then Blood is as fast as PyTorch on one thread or faster.

Gated DeltaNet runs one step at a time. transformers splits a sequence into chunks and turns most of the work into matrix products. In an experiment with Accelerate, the forward pass of 1,024 steps with four heads took the same time both ways for heads of 16 columns, as in these models, and half the time in chunks of 64 for heads of 64 columns. Qwen3.5 has heads of 128 columns.

The losses of Blood and PyTorch are the same to within 1e-5 at first. Rounding differences then grow, to 2e-2 after 30 updates for the stack of linear layers with windows of 64, and stay below 1e-5 for the others. `just charlm-bench` repeats the measurement.

## Compared with PyTorch

- The outputs of both kinds of layer and all of their gradients match `Qwen3_5DecoderLayer` of transformers 5.27.1 to within 1e-5 of the largest number in each. So do the outputs one step at a time.
- Three steps of both optimizers match `torch.optim` 2.16.0 to within 1e-5. PyTorch rounds to bfloat16 inside Muon. This package uses FP32, and so does the reference it was compared with.
- `just recall-check` loads weights trained in Blood into transformers. The scores differed by 1.2e-6 of the largest one, and all 256 answers were the same.

`python tests/autograd/fixtures.py` writes the expected values again. Both scripts need [these versions](../../tests/autograd/requirements.txt).

## Limits

Only matrices, FP32 and one thread per tape. `delta_rule` keeps the memory of every step for the way back, which takes `rows × columns² / heads × 8` bytes.

## Licence

MIT. See [LICENSE](LICENSE).
