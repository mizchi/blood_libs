"""Trains the models of `just charlm` in PyTorch on the same weights and characters, and compares the losses and the time per update.

    just charlm-bench

runs it for windows of 64 and 512 characters, with Blood alone and with Accelerate, against PyTorch on one CPU thread, on the threads PyTorch picks, and on the GPU (mps).
"""
import argparse
import inspect
import os
import statistics
import time

import torch
import torch.nn.functional as F
import torch.optim._muon as muon
from safetensors.torch import load_file
from transformers.models.qwen3_5 import modeling_qwen3_5 as qwen
from transformers.models.qwen3_5.configuration_qwen3_5 import Qwen3_5TextConfig

HIDDEN, HEADS, MLP, CHARS = 64, 4, 128, 96


def config(kind):
    return Qwen3_5TextConfig(
        hidden_size=HIDDEN, intermediate_size=MLP, num_hidden_layers=1, vocab_size=CHARS, layer_types=[kind],
        linear_num_key_heads=HEADS, linear_num_value_heads=HEADS, linear_key_head_dim=16, linear_value_head_dim=16,
        linear_conv_kernel_dim=4, num_attention_heads=4, num_key_value_heads=2, head_dim=16,
        rope_parameters={"rope_type": "default", "rope_theta": 10000.0, "partial_rotary_factor": 1.0},
    )


class Net(torch.nn.Module):
    def __init__(self, weights, prefix):
        super().__init__()
        count = 1 + max(int(k.split(".")[1]) for k in weights if k.startswith(prefix + "layers."))
        kinds = ["linear_attention" if f"{prefix}layers.{i}.linear_attn.A_log" in weights else "full_attention" for i in range(count)]
        self.configs = [config(k) for k in kinds]
        for c in self.configs:
            c._attn_implementation = "eager"
        self.layers = torch.nn.ModuleList(qwen.Qwen3_5DecoderLayer(c, 0) for c in self.configs)
        self.chars = torch.nn.Parameter(torch.zeros(CHARS, HIDDEN))
        self.norm = qwen.Qwen3_5RMSNorm(HIDDEN, eps=1e-6)
        self.head = torch.nn.Parameter(torch.zeros(CHARS, HIDDEN))
        self.places = qwen.Qwen3_5TextRotaryEmbedding(config("full_attention"))
        self.load_state_dict({k.removeprefix(prefix).replace("chars.weight", "chars").replace("head.weight", "head"): v
                              for k, v in weights.items() if k.startswith(prefix) and not k.endswith(("/losses", "/ms"))})

    def forward(self, ids):
        x = self.chars[ids]
        steps = ids.shape[1]
        mask = torch.full((steps, steps), float("-inf"), device=ids.device).triu(1)[None, None]
        places = self.places(x, torch.arange(steps, device=ids.device)[None, None])
        for layer, c in zip(self.layers, self.configs):
            x = layer(x, position_embeddings=places, attention_mask=mask) if c.layer_types[0] == "full_attention" else layer(x, position_embeddings=None)
        return self.norm(x) @ self.head.T


def fp32_muon():
    # PyTorch は Muon の中で bfloat16 に丸める。Blood 側と同じ計算にするため FP32 にする。
    source = inspect.getsource(muon._zeropower_via_newtonschulz)
    exec(source.replace("torch.bfloat16", "torch.float32"), muon.__dict__)


def hidden(name):
    return name.endswith(("_proj.weight", "_proj_qkv.weight", "_proj_z.weight"))


def train(weights, name, device):
    net = Net(weights, name + "/").to(device)
    named = list(net.named_parameters())
    optimizers = [torch.optim.Muon([p for n, p in named if hidden(n)], lr=0.02, weight_decay=0, momentum=0.95, nesterov=True),
                  torch.optim.AdamW([p for n, p in named if not hidden(n)], lr=0.003, weight_decay=0)]
    ids, nexts = weights["ids"].to(device), weights["next"].to(device)
    losses, ms = [], []
    for step in range(ids.shape[0]):
        start = time.perf_counter()
        loss = F.cross_entropy(net(ids[step]).flatten(0, 1), nexts[step].flatten())
        for o in optimizers:
            o.zero_grad()
        loss.backward()
        for o in optimizers:
            o.step()
        losses.append(loss.item())  # item() は GPU の計算が終わるのを待つ
        ms.append((time.perf_counter() - start) * 1000)
    return losses, ms


if __name__ == "__main__":
    args = argparse.ArgumentParser()
    args.add_argument("trace")
    args.add_argument("--device", default="cpu")
    args.add_argument("--threads", type=int, default=0)
    a = args.parse_args()
    if a.threads:
        torch.set_num_threads(a.threads)
    fp32_muon()
    how = f"cpu, {torch.get_num_threads()} threads" if a.device == "cpu" else a.device
    weights = load_file(a.trace)
    window = weights["ids"].shape[2]
    for name in sorted({k.split("/")[0] for k in weights if "/" in k}):
        losses, ms = train(weights, name, a.device)
        theirs = weights[name + "/losses"].tolist()
        far = max(abs(x - y) for x, y in zip(losses, theirs))
        # 最初の 1 回は準備の時間を含むので除く。
        print(f"{os.path.basename(a.trace)}\t{window}\t{name}\tPyTorch {how}\t{statistics.median(ms[1:]):.1f}"
              f"\tBlood\t{statistics.median(weights[name + '/ms'].tolist()[1:]):.1f}\tloss gap {far:.1e}\tfirst {losses[0]:.5f} {theirs[0]:.5f}", flush=True)
