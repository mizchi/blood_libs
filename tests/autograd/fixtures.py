"""Write the expected values for the tests of pkgs/autograd, from transformers and PyTorch.

    python tests/autograd/fixtures.py
"""
import inspect
import pathlib

import torch
import torch.optim._muon as muon
from safetensors.torch import save_file
from transformers.models.qwen3_5 import modeling_qwen3_5 as qwen
from transformers.models.qwen3_5.configuration_qwen3_5 import Qwen3_5TextConfig

OUT = pathlib.Path(__file__).resolve().parents[2] / "pkgs" / "autograd" / "testdata"


def config(hidden, heads, mlp, **attention):
    return Qwen3_5TextConfig(**{
        "hidden_size": hidden, "intermediate_size": mlp, "num_hidden_layers": 1, "layer_types": ["linear_attention"],
        "linear_num_key_heads": heads, "linear_num_value_heads": heads,
        "linear_key_head_dim": hidden // heads, "linear_value_head_dim": hidden // heads, "linear_conv_kernel_dim": 4,
        "num_attention_heads": heads, "num_key_value_heads": heads, "head_dim": hidden // heads, "vocab_size": 8,
        **attention,
    })


def run(block, x, made, window):
    """The output of a layer. Attention also needs the positions, and a mask that hides the future, and with a window the distant past."""
    steps = x.shape[1]
    mask = torch.full((steps, steps), float("-inf")).triu(1)
    if window:
        mask = mask + torch.full((steps, steps), float("-inf")).tril(-window)
    mask = mask[None, None]
    if made.layer_types[0] == "linear_attention":
        return block(x, position_embeddings=None)
    made._attn_implementation = "eager"
    places = qwen.Qwen3_5TextRotaryEmbedding(made)(x, torch.arange(x.shape[1])[None, None])
    return block(x, position_embeddings=places, attention_mask=mask)


def layer(made, window=0):
    torch.manual_seed(1)
    block = qwen.Qwen3_5DecoderLayer(made, 0).float()
    with torch.no_grad():
        for name, p in block.named_parameters():
            p.copy_(torch.rand_like(p) + 0.2 if name.endswith("A_log") else torch.randn_like(p) * 0.4)
    x = torch.randn(2, 6, made.hidden_size, requires_grad=True)
    pull = torch.randn(2, 6, made.hidden_size)
    y = run(block, x, made, window)
    (y * pull).sum().backward()
    out = {"x": x, "pull": pull, "y": y, "grad.x": x.grad}
    for name, p in block.named_parameters():
        out[name], out["grad." + name] = p, p.grad
    return out


def optimizers():
    # PyTorch orthogonalizes in bfloat16. The port uses FP32, so the same source runs in FP32 here.
    source = inspect.getsource(muon._zeropower_via_newtonschulz)
    assert "torch.bfloat16" in source
    exec(source.replace("torch.bfloat16", "torch.float32"), muon.__dict__)
    torch.manual_seed(2)
    out = {}
    for name, shape in {"wide": (4, 9), "tall": (9, 4)}.items():
        start, grads = torch.randn(shape), [torch.randn(shape) for _ in range(3)]
        out[f"{name}.start"] = start
        for i, g in enumerate(grads):
            out[f"{name}.grad{i}"] = g
        for kind, make in {
            "muon": lambda p: torch.optim.Muon([p], lr=0.02, weight_decay=0.1, momentum=0.95, nesterov=True),
            "adamw": lambda p: torch.optim.AdamW([p], lr=0.02, weight_decay=0.1),
        }.items():
            p = torch.nn.Parameter(start.clone())
            optimizer = make(p)
            for g in grads:
                p.grad = g.clone()
                optimizer.step()
            out[f"{name}.{kind}"] = p
    return out


if __name__ == "__main__":
    OUT.mkdir(parents=True, exist_ok=True)
    # The defaults of transformers differ from the published models here.
    rope = {"rope_type": "default", "rope_theta": 10000000, "partial_rotary_factor": 0.25}
    attention = config(16, 4, 24, layer_types=["full_attention"], num_key_value_heads=2, head_dim=16, rope_parameters=rope)
    makers = {"layer": lambda: layer(config(16, 2, 24)), "attention": lambda: layer(attention), "window": lambda: layer(attention, window=3), "optim": optimizers}
    for name, make in makers.items():
        save_file({k: v.detach().contiguous().clone() for k, v in make().items()}, OUT / f"{name}.safetensors")
        print(OUT / f"{name}.safetensors")
