"""剛体の物理エンジンを Wasm にして、Node.js の 1 スレッドで速さと大きさを比べる。"""
import argparse
import fcntl
import gzip
import json
import os
import re
import shutil
import subprocess
import sys
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
HARNESS = ROOT / "bench/physics"
OUT = ROOT / "dist/physics/wasm"
SUITES = ("rigid2", "rigid3")
# 長い場面は 1 step が重いので、step 数を減らす。
SCENES = {
    "rigid2": [("pyramid", 40, 600, "-"), ("pyramid", 100, 200, "-"), ("pile", 5000, 300, "-"), ("pyramid", 40, 600, "rest"), ("pile", 5000, 300, "rest")],
    "rigid3": [("pyramid", 40, 200, "-"), ("pyramid", 100, 60, "-"), ("pile", 5000, 200, "-"), ("pyramid", 40, 600, "rest"), ("pile", 5000, 200, "rest")],
}
# measure の引数は bench/physics/box2d.c と同じ。
MEASURE = """
@export("measure")
pub fn measure_{suite}(kind: u32, size: u32, count: u32, rests: u32, which: u32) -> f32 {{
    let w = if kind == 0 {{ pyramid{d}(size.to_u64()) }} else {{ pile{d}(size.to_u64()) }}
    w.rest = rests != 0
    for _ in 0..count {{ w.step(1.0 / 60.0) }}
    if which == 0 {{ w.position(w.len()).1 }} else if which == 2 {{ w.stats().pairs.to_f32() }} else {{ 0.0 }}
}}
"""
FEATURES = ("tail-call", "bulk-memory", "simd", "sign-ext", "nontrapping-float-to-int", "mutable-globals", "multivalue")


def run(cmd, **kw):
    r = subprocess.run([str(c) for c in cmd], stdout=subprocess.PIPE, stderr=subprocess.PIPE, text=True, **kw)
    if r.returncode:
        sys.exit(f"{' '.join(str(c) for c in cmd[:4])} ... が失敗した\n{r.stderr or r.stdout}")
    return r.stdout


def build_c(name, src, kind, zig):
    """Box2D / Box3D を zig cc で Wasm にする。kind は scalar、simd、small。"""
    upper, src = name.upper(), Path(src).resolve(strict=True)
    simd = kind == "simd"
    flags = ["-target", "wasm32-wasi", "-std=gnu17", "-Oz" if kind == "small" else "-O3", "-DNDEBUG", "-D_WASI_EMULATED_PROCESS_CLOCKS",
             "-ffunction-sections", "-fdata-sections", f"-I{src / 'include'}", f"-I{src / 'src'}"]
    # __EMSCRIPTEN__ があると SSE2 の経路を使うので、SSE2 の命令は sse2/ で Wasm SIMD に置き換える。
    flags += ["-msimd128", "-D__EMSCRIPTEN__", f"-I{HARNESS / 'sse2'}"] if simd else [f"-D{upper}_DISABLE_SIMD"]
    objects = OUT / f"{name}-{kind}"
    objects.mkdir(parents=True, exist_ok=True)

    def compile_one(f):
        # この 3 つは、Emscripten だとスレッドのための関数を呼ぶ。
        plain = ["-U__EMSCRIPTEN__"] if simd and f.name in ("timer.c", "parallel_for.c", "scheduler.c") else []
        o = objects / f"{f.name}.o"
        run([*zig, "cc", *flags, *plain, "-c", f, "-o", o])
        return o

    with ThreadPoolExecutor(os.cpu_count()) as pool:
        built = list(pool.map(compile_one, [*sorted((src / "src").glob("*.c")), HARNESS / f"{name}.c"]))
    out = OUT / f"{name}-{kind}.wasm"
    run([*zig, "cc", "-target", "wasm32-wasi", "-mexec-model=reactor", *built, "-o", out, "-Wl,--gc-sections", "-s"])
    return out


def workspace(space):
    """場面は bench/physics.blood のものを使う。export する関数を持つパッケージは、別の workspace に作る。"""
    shutil.rmtree(space, ignore_errors=True)
    shutil.copytree(ROOT / "pkgs/rigid", space / "rigid")
    toolchain = re.search(r'toolchain: "[^"]+"', (ROOT / "workspace.blood").read_text()).group(0)
    members = ", ".join(f'"{m}"' for m in ("rigid", *(f"measure_{s}" for s in SUITES)))
    (space / "workspace.blood").write_text(f"Workspace {{\n    members: [{members}]\n    {toolchain}\n}}\n")
    source = (ROOT / "bench/physics.blood").read_text()
    for s in SUITES:
        d, package = s[-1], space / f"measure_{s}"
        package.mkdir()
        scenes = "\n".join(re.search(rf"(?ms)^priv fn {f}{d}\(.*?^}}\n", source).group(0) for f in ("pyramid", "pile"))
        (package / f"measure_{s}.blood").write_text(scenes + MEASURE.format(suite=s, d=d))
        (package / "package.blood").write_text(
            f'Package {{\n    name: "measure_{s}"\n    version: "0.1.0"\n    ffi: Ffi {{ symbols: ["measure"] }}\n'
            '    deps: [\n        Dep { name: "rigid", caps: [.Scheduler] }\n    ]\n}\n')


def split_fma(space):
    """fma を積と和に分ける。Wasm には fma の命令がなく、1 レーンずつの関数呼び出しになるため。"""
    x = r"([^,()]+)"
    for f in (space / "rigid").glob("*.blood"):
        text = re.sub(rf"std\.simd\.f32x\d\.fma\(std\.simd\.f32x\d\.neg\({x}\), {x}, {x}\)", r"(\3 - \1 * \2)", f.read_text())
        text = re.sub(rf"std\.simd\.f32x\d\.fma\({x}, {x}, {x}\)", r"(\1 * \2 + \3)", text)
        if re.search(r"simd\.f32x\d\.fma", text):
            sys.exit(f"{f.name} に、分けられない fma がある")
        f.write_text(text)


def build_blood(suites):
    """そのままのものと、fma を分けたもの。Blood はデータベースを共有するので、1 つずつビルドする。"""
    built = []
    for name in ("blood", "blood-split"):
        space = OUT / name
        workspace(space)
        if name == "blood-split":
            split_fma(space)
        for s in suites:
            for kind, level in (("simd", "3"), ("small", "z")):
                out = OUT / f"{name}-{s}-{kind}.wasm"
                run(["blood", "build", f"measure_{s}", "--emit", "cdylib", "--target", "wasm32-unknown-unknown", "--release", "--opt", level, "--lto", "full", "-o", out], cwd=space)
                built.append((s, kind, name, out))
    return built


def optimize(tool, level, file):
    out = OUT / f"{file.stem}{level}.wasm"
    run([tool, *(f"--enable-{f}" for f in FEATURES), level, file, "-o", out])
    return out


def main():
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument("suites", nargs="*", help=f"計測する種類 ({', '.join(SUITES)})。省略時は両方")
    p.add_argument("--box2d", metavar="DIR", help="erincatto/box2d のチェックアウト")
    p.add_argument("--box3d", metavar="DIR", help="erincatto/box3d のチェックアウト")
    p.add_argument("--add", metavar="SUITE:NAME=FILE", action="append", default=[], help="measure を export する Wasm を加える。コンポーネントでもよい。例: rigid2:lyren=flat.wasm")
    p.add_argument("--wasm-opt", metavar="FILE", default=shutil.which("wasm-opt"), help="Binaryen の wasm-opt。小さい版をさらに縮める")
    p.add_argument("--quick", action="store_true", help="820 個のピラミッドだけを測る")
    a = p.parse_args()
    suites = a.suites or SUITES
    if set(suites) - set(SUITES):
        p.error(f"種類は {', '.join(SUITES)} から選ぶ")
    added = [re.fullmatch(r"(rigid[23]):([^=]+)=(.+)", x) for x in a.add]
    if not all(added):
        p.error("--add は SUITE:NAME=FILE の形で書く")
    zig = os.environ.get("ZIG", "zig").split()
    OUT.mkdir(parents=True, exist_ok=True)
    lock = open(OUT.parent / ".lock", "w")
    try:
        fcntl.flock(lock, fcntl.LOCK_EX | fcntl.LOCK_NB)
    except BlockingIOError:
        p.error("別の計測が実行中")

    # ビルドをすべて終えてから計測する。
    fast, small = {s: {} for s in SUITES}, {s: {} for s in SUITES}
    for name, src, suite in (("box2d", a.box2d, "rigid2"), ("box3d", a.box3d, "rigid3")):
        if src and suite in suites:
            fast[suite][name] = build_c(name, src, "scalar", zig)
            fast[suite][f"{name}-simd"] = build_c(name, src, "simd", zig)
            small[suite][name] = build_c(name, src, "small", zig)
    for suite, kind, name, file in build_blood(suites):
        (small if kind == "small" else fast)[suite][name] = file
    for m in added:
        if m[1] in suites:
            fast[m[1]][m[2]] = Path(m[3]).resolve(strict=True)
    if a.wasm_opt:
        for s in suites:
            small[s] = {name: optimize(a.wasm_opt, "-Oz", f) for name, f in small[s].items()}

    print(f"{'大きさ':<16}{'速さ優先':>14}{'gzip':>10}{'最小':>10}{'gzip':>10}")
    for s in suites:
        for name, f in fast[s].items():
            pair = [f, small[s].get(name)]
            print(f"{s + ' ' + name:<19}" + "".join(f"{f.stat().st_size:>12,}{len(gzip.compress(f.read_bytes(), 9)):>10,}" if f else "" for f in pair))
    out = []
    node = os.environ.get("NODE", "node")
    for s in suites:
        files = [f"{name}={f}" for name, f in fast[s].items()]
        print(f"\n{'1 step の平均 ms':<24}" + "".join(f"{name:>14}" for name in fast[s]))
        for scene in SCENES[s][:1] if a.quick else SCENES[s]:
            rows = [json.loads(x) for x in run([node, "--no-warnings", HARNESS / "wasm.mjs", s, *scene, *files]).splitlines()]
            out += rows
            print(f"{rows[0]['name']:<29}" + "".join(f"{r['mean_ns'] / 1e6:>14.3f}" for r in rows), flush=True)
            print(f"{'  高さ m':<27}" + "".join(f"{r['last_y']:>14.2f}" for r in rows), flush=True)
    (OUT / "wasm.json").write_text(json.dumps(out, ensure_ascii=False, indent=1) + "\n")


if __name__ == "__main__":
    main()
