"""Give the weights that Blood trained to the Qwen3.5 layer of transformers, and compare the scores.

    just recall --save dist/recall.safetensors
    python tests/autograd/check.py dist/recall.safetensors
"""
import sys

import torch
from fixtures import config
from safetensors.torch import load_file
from transformers.models.qwen3_5 import modeling_qwen3_5 as qwen

w = load_file(sys.argv[1])
hidden = w["keys.weight"].shape[1]
heads = w["layer.linear_attn.A_log"].numel()
block = qwen.Qwen3_5DecoderLayer(config(hidden, heads, w["layer.mlp.up_proj.weight"].shape[0]), 0).float()
block.load_state_dict({k.removeprefix("layer."): v for k, v in w.items() if k.startswith("layer.")})
norm = qwen.Qwen3_5RMSNorm(hidden, eps=1e-6)
norm.load_state_dict({"weight": w["norm.weight"]})

with torch.no_grad():
    x = w["keys.weight"][w["example.keys"]] + w["values.weight"][w["example.values"]]
    want = w["example.scores"]
    scores = norm(block(x, position_embeddings=None)[:, -want.shape[1]:]) @ w["head.weight"].T
gap = ((scores - want).abs().max() / scores.abs().max()).item()
same = (scores.argmax(-1) == want.argmax(-1)).float().mean().item()
print(f"largest difference {gap:.1e} of the largest score, same answer in {same:.1%} of {want.shape[0] * want.shape[1]}")
sys.exit(gap > 1e-4 or same < 1)
