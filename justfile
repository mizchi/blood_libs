set positional-arguments

run *args:
    blood run -- "$@"

ripple:
    blood run blood_libs.ripple.main

pixelmatch *args:
    blood run --release blood_libs.pixelmatch.main -- "$@"

png *args:
    blood run --release blood_libs.png.main -- "$@"

png-test:
    BLOOD_NO_VERDICT_CACHE=1 blood test -k PNG --engine native
    python3 bench/png.py

png-bench *args:
    python3 bench/png.py --bench "$@"

parquet *args:
    blood run blood_libs.parquet.main -- "$@"

ports-test:
    BLOOD_NO_VERDICT_CACHE=1 blood test -k Ripple --engine native
    BLOOD_NO_VERDICT_CACHE=1 blood test -k Pixelmatch --engine native
    BLOOD_NO_VERDICT_CACHE=1 blood test -k Parquet --engine native
    python3 tests/ports/check.py

crates-test:
    BLOOD_NO_VERDICT_CACHE=1 blood test pkgs
    python3 tests/crates/examples.py
    python3 tests/crates/check.py
    cargo test --locked --manifest-path tests/crates/Cargo.toml --features harness --test harness
    python3 bench/crates.py --check 1000

crates-tables *args:
    cd tests/crates && cargo run --release --locked --bin tables -- "$@"

# 移植と元の crate の速さを、出力が同じことを確かめながら比べる
crates-bench *args:
    python3 bench/crates.py "$@"

ports-bench *args:
    python3 bench/ports.py "$@"

linalg-test:
    blood test pkgs/blas pkgs/lapack pkgs/blas_avx512 --engine native

linalg-bench *args:
    python3 bench/linalg/compare.py "$@"

# 上書きできる線形注意と、できない線形注意を学習して比べる
recall *args:
    blood run --release blood_libs.recall.main -- "$@"

# Blood で学習した重みを transformers に渡し、点数が同じかを見る（tests/autograd/requirements.txt の Python が要る）
recall-check:
    just recall --save dist/recall.safetensors
    python3 tests/autograd/check.py dist/recall.safetensors

# 線形注意 3 層と softmax 1 層を混ぜたモデルに、文章の次の 1 文字を学習させる
charlm *args:
    blood run --release blood_libs.charlm.main -- "$@"

# 8 層・幅 128 の模型を、リポジトリのほかの Markdown も読ませて学習する。採点に使う 3 ファイルの最後の 1 割は学習に入れない
charlm-large *args:
    #!/usr/bin/env bash
    set -euo pipefail
    more=()
    while read -r f; do more+=(--train "$f"); done < <(git ls-files '*.md' | grep -vx -e docs/using-blood.md -e PERFORMANCE.md -e docs/blood-wasm-perf.md)
    just charlm --accelerate --hidden 128 --layers 8 --steps 3200 --sliding 64 "${more[@]}" "$@"

# charlm と同じ学習を PyTorch にもさせ、損失が同じことを確かめてから 1 回の更新の時間を比べる（tests/autograd/requirements.txt の Python が要る）
charlm-bench:
    #!/usr/bin/env bash
    set -euo pipefail
    mkdir -p dist
    for window in 64 512; do
        just charlm --trace dist/charlm-$window.safetensors --steps 30 --window $window
        for how in "--threads 1" "" "--device mps"; do python3 bench/autograd/compare.py dist/charlm-$window.safetensors $how; done
        just charlm --accelerate --trace dist/charlm-$window-accelerate.safetensors --steps 30 --window $window
        python3 bench/autograd/compare.py dist/charlm-$window-accelerate.safetensors --threads 1
    done

autograd-test:
    blood test pkgs/autograd pkgs/autograd_accelerate pkgs/safetensors --engine native

linalg-gpu-test:
    bash tests/wgpu/run.sh compute

linalg-gpu-bench:
    bash tests/wgpu/run.sh compute-bench

metal-test:
    bash tests/metal/run.sh test

metal-bench:
    bash tests/metal/run.sh bench

metal-demo *args:
    bash tests/metal/run.sh demo "$@"

wgpu-setup:
    bash tools/setup-wgpu.sh

wgpu-test:
    bash tests/wgpu/run.sh headless

wgpu-window-test:
    bash tests/wgpu/run.sh window

wgpu-bench:
    bash tests/wgpu/run.sh bench

wgpu-compare *args:
    python3 tests/wgpu/kagura/compare.py "$@"

wgpu-demo *args:
    bash tests/wgpu/run.sh demo "$@"

engine *args:
    bash engine/run.sh play "$@"

engine-shot *args:
    bash engine/run.sh shot "$@"

engine-test:
    BLOOD_NO_VERDICT_CACHE=1 blood test --frozen pkgs/collision3d pkgs/character3d pkgs/trigger pkgs/prefab pkgs/gltf pkgs/gltf_prefab pkgs/voxel_mesh pkgs/mesh_edit pkgs/scene3d pkgs/render_graph --engine native
    bash engine/run.sh test

engine-smoke:
    bash engine/run.sh smoke

engine-web:
    cd engine/web && npm run build && npm test

engine-studio:
    just engine-web
    @echo "Open http://127.0.0.1:8787/studio.html"
    python3 -m http.server 8787 --bind 127.0.0.1 --directory dist/tidegate

engine-scene-bench:
    just engine-web
    node engine/web/studio/bench.mjs
    bash engine/run.sh bench-scene

engine-bench *args:
    node engine/web/bench.mjs "$@"

engine-deploy:
    cd engine/web && npm run deploy

game *args:
    bash tests/game/run.sh play "$@"

game-shot *args:
    bash tests/game/run.sh shot "$@"

game-test:
    blood test pkgs/game_loop pkgs/scene pkgs/assets pkgs/game_text pkgs/raster2d pkgs/gltf
    bash tests/game/run.sh audio
    bash tests/game/run.sh test

gltf-demo *args:
    bash tests/game/run.sh model "$@"

physics-demo *args:
    blood run --release blood_libs.physdemo.main -- "$@"

physics-test:
    BLOOD_NO_VERDICT_CACHE=1 blood test pkgs/sand --engine native
    BLOOD_NO_VERDICT_CACHE=1 blood test pkgs/rigid --engine native

physics-bench *args:
    python3 bench/physics.py "$@"

physics-wasm-bench *args:
    python3 bench/physics_wasm.py "$@"

sqlite *args:
    blood run --release blood_libs.sqlite.main -- "$@"

# 本家 SQLite (Python の sqlite3) との差分テスト。差が 1 件でもあれば失敗する。
sqlite-test:
    BLOOD_NO_VERDICT_CACHE=1 blood test -k 'sqlite:' --engine native
    python3 tests/sqlite/check.py
    python3 tests/sqlite/check.py --bin dist/sqlite --batch 0:3
    python3 tests/sqlite/files.py --bin dist/sqlite
    python3 tests/sqlite/files.py --bin dist/sqlite --batch 0
    python3 tests/sqlite/fuzz.py --bin dist/sqlite
    python3 tests/sqlite/fuzz.py --bin dist/sqlite --batch 0:3
    python3 tests/sqlite/bulk.py --bin dist/sqlite

# 公式の sqllogictest 全ファイル。初回だけ約 116 MB を取得する。
sqlite-logic *args:
    python3 tests/sqlite/logic.py "$@"

# 未対応の機能も含めた監査。件数を報告するだけで、差があっても失敗しない。
sqlite-audit *args:
    python3 tests/sqlite/check.py features --report dist/sqlite-audit.json "$@"

sqlite-bench *args:
    python3 bench/sqlite.py "$@"

plan *args:
    blood run blood_libs.plan.main -- "$@"

kv *args:
    blood run blood_libs.kv.main -- "$@"

flat *args:
    blood run blood_libs.snapshot.main -- "$@"

flat-derive:
    blood show snapshot.Entry snapshot.Snapshot --expanded | sed -n '/^impl flatbuffers\.FlatBuffers /,/^}/p'

flat-schema:
    schema=$(blood run blood_libs.snapshot.main -- schema) && printf '%s\n' "$schema" > examples/snapshot.fbs

flat-test:
    BLOOD_NO_VERDICT_CACHE=1 blood test pkgs/snapshot/flat_snapshot_tests.blood --engine native
    python3 tests/flat_interop.py

flat-bench:
    python3 bench/compare.py

# docs/using-blood.md の表
habits-bench *args:
    blood bench bench/habits.blood "$@"

kv-diff *args:
    blood run blood_libs.kv.diff.main -- "$@"

kv-derive:
    blood show blood_libs.kv.diff.Diff --expanded

kv-linear:
    #!/usr/bin/env python3
    import json, shutil, subprocess, tempfile
    from pathlib import Path
    with tempfile.TemporaryDirectory() as tmp:
        root = Path(tmp)
        (root / 'package.blood').write_text('Package { name: "kv_store" }\n')
        for src in ['kv.blood', 'kv_compact.blood', 'kv_wal.blood']:
            shutil.copy(Path('pkgs/kv_store') / src, root)
        shutil.copy('examples/linear.blood.fail', root / 'linear_tests.blood')
        result = subprocess.run(['blood', 'check', '--all-errors', '--json'], cwd=root, stdout=subprocess.PIPE)
        diagnostics = json.loads(result.stdout)['diagnostics']
        expected = {'forgotten close': 'linear_not_consumed', 'double close': 'use_after_move', 'forgotten join': 'linear_not_consumed'}
        for error in diagnostics:
            print(error.splitlines()[0])
        if result.returncode == 0 or len(diagnostics) != len(expected) or not all(
            any(name in error and code in error for error in diagnostics) for name, code in expected.items()
        ):
            raise SystemExit('想定した 3 件のコンパイルエラーが揃いませんでした')

kv-model:
    BLOOD_NO_VERDICT_CACHE=1 blood test -k 'KV model' --show-output

kv-crash:
    blood test -k 'WAL crash' --seeds 256
    blood test -k 'compact survives cuts'

wasm: (_build-wasm "kv")

model-wasm: (_build-wasm "checker")

model-web port="8765": model-wasm
    python3 -m http.server "{{port}}" --bind 127.0.0.1 --directory web

model-test: model-wasm
    wasm-tools validate web/checker.wasm
    pnpm --dir .e2e exec playwright test

# 明示したツールチェーンを優先し、macOS では Apple Clang を避ける。
_build-wasm name:
    #!/usr/bin/env bash
    set -eu
    if [[ $(uname -s) == Darwin ]] && command -v brew >/dev/null; then
        prefix=$(brew --prefix)
        if [[ -z ${BLOOD_CC:-} && -x "$prefix/opt/llvm/bin/clang" ]]; then
            export BLOOD_CC="$prefix/opt/llvm/bin/clang"
        fi
        if [[ -z ${BLOOD_WASM_LD:-} && -x "$prefix/opt/lld/bin/wasm-ld" ]]; then
            export BLOOD_WASM_LD="$prefix/opt/lld/bin/wasm-ld"
        fi
    fi
    if [[ -z ${BLOOD_WASM_LD:-} ]] && ! command -v wasm-ld >/dev/null && command -v rustup >/dev/null; then
        if dir=$(rustup run stable rustc --print target-libdir 2>/dev/null) && [[ -x "$dir/../bin/gcc-ld/wasm-ld" ]]; then
            export BLOOD_WASM_LD="$dir/../bin/gcc-ld/wasm-ld"
        fi
    fi
    if [[ "$1" == checker ]]; then
        blood build wal_model --emit cdylib --target wasm32-unknown-unknown --release --opt z -o web/checker.wasm
    else
        mkdir -p dist
        blood build blood_libs.kv.wasm.main --target wasm32-wasip1 --release --opt z -o dist/kv.wasm
    fi

wasm-demo: wasm
    wasmtime dist/kv.wasm < examples/kv.json

wasm-test: wasm
    #!/usr/bin/env bash
    set -eu
    wasm-tools validate dist/kv.wasm
    native=$(blood run blood_libs.kv.wasm.main < examples/kv.json)
    wasm=$(wasmtime dist/kv.wasm < examples/kv.json)
    test "$native" = "$wasm"
    wal=$(mktemp)
    trap 'rm -f "$wal"' EXIT
    blood run blood_libs.kv.main -- --db "$wal" put language '日本語' >/dev/null
    test "$(wasmtime dist/kv.wasm < "$wal")" = '{"language":"日本語"}'
    echo "WASI とネイティブの出力が一致し、WAL の読み込みに成功しました"

# Wasm ランタイム（pkgs/wasm/README.md）。
wasm-rt *args:
    blood run --release blood_libs.wasm.main -- "$@"

wasm-rt-test:
    #!/usr/bin/env bash
    set -euo pipefail
    BLOOD_NO_VERDICT_CACHE=1 blood test -k Wasm --engine native
    tools=$(mktemp -d)
    trap 'rm -rf "$tools"' EXIT
    blood build blood_libs.wasm.wast.main --release -o "$tools/wast"
    blood build blood_libs.wasm.main --release -o "$tools/wasm"
    python3 tests/wasm/spec.py --quiet --tool "$tools/wast"
    python3 tests/wasm/spec.py --quiet --tool "$tools/wast" --strict
    python3 tests/wasm/spec.py --quiet --tool "$tools/wast" --ordered
    python3 tests/wasm/arithmetic.py --quiet --tool "$tools/wast"
    python3 tests/wasm/loops.py --quiet --tool "$tools/wast"
    python3 tests/wasm/lanes.py --quiet --tool "$tools/wast"
    python3 tests/wasm/bulk.py --wasm "$tools/wasm"
    python3 tests/wasm/tiers.py --wasm "$tools/wasm"
    python3 tests/wasm/wasi.py --wasm "$tools/wasm"
    case "$(uname -sm)" in
        "Linux x86_64") first=--quick ;;
        "Linux aarch64" | "Darwin arm64") first=--run ;;
        *) exit ;;
    esac
    python3 tests/wasm/spec.py --quiet --tool "$tools/wast" --fast --opt 0
    python3 tests/wasm/arithmetic.py --quiet --tool "$tools/wast" --fast --opt 0
    python3 tests/wasm/loops.py --quiet --tool "$tools/wast" --fast --opt 0
    python3 tests/wasm/lanes.py --quiet --tool "$tools/wast" --fast --opt 0
    python3 tests/wasm/wasi.py --wasm "$tools/wasm" $first
    [ "$first" = --quick ] || exit 0
    python3 tests/wasm/spec.py --quiet --tool "$tools/wast" --count --opt 0
    python3 tests/wasm/wasi.py --wasm "$tools/wasm" --count
    python3 tests/wasm/spec.py --quiet --tool "$tools/wast" --mixed odd
    python3 tests/wasm/spec.py --quiet --tool "$tools/wast" --mixed even
    python3 tests/wasm/wasi.py --wasm "$tools/wasm" --mixed

# x86-64 の Linux で、AArch64 の機械語をエミュレーターで試す
wasm-rt-test-arm:
    #!/usr/bin/env bash
    set -euo pipefail
    tools=$(mktemp -d)
    trap 'rm -rf "$tools"' EXIT
    blood build blood_libs.wasm.wast.main --release -o "$tools/wast"
    python3 tests/wasm/spec.py --quiet --tool "$tools/wast" --arm --opt 0
    python3 tests/wasm/spec.py --quiet --tool "$tools/wast" --arm --opt 0 --fast
    python3 tests/wasm/arithmetic.py --quiet --tool "$tools/wast" --arm --opt 0 --fast
    python3 tests/wasm/loops.py --quiet --tool "$tools/wast" --arm --opt 0 --fast
    python3 tests/wasm/lanes.py --quiet --tool "$tools/wast" --arm --opt 0 --fast
    python3 tests/wasm/lanes.py --quiet --tool "$tools/wast" --arm

wasm-rt-bench *args:
    python3 bench/wasm.py "$@"

wasm-rt-bench-async *args:
    python3 bench/wasm_async.py "$@"

# Blood の公開関数を JavaScript から呼ぶための接着コード（pkgs/wasm_bind/README.md）。
wasm-bind *args:
    blood run --release blood_libs.wasm_bind.main -- "$@"

wasm-bind-test:
    python3 tests/wasm_bind/check.py
    python3 tests/wasm_bind/declarations.py dist/wasm-bind
    python3 tests/wasm_bind/packages.py

wasm-bind-bench *args:
    python3 bench/wasm_bind/run.py "$@"

# WIT から Blood の型と接着コードを作り、WebAssembly のコンポーネントにする（pkgs/wit_bind/README.md）。
wit-bind *args:
    blood run --release blood_libs.wit_bind.main -- "$@"

wit-bind-test *wasi:
    blood test -k wit_bind
    blood build blood_libs.wit_bind.main --release -o dist/wit-bind
    python3 tests/wit_bind/readme.py dist/wit-bind dist/wit-bind-readme "$@"

# wit-bindgen と wasm-tools のソースにある試験を通す。用意するものは tests/wit_bind/official.sh を見る。
wit-bind-test-official wit_bindgen wasm_tools:
    blood build blood_libs.wit_bind.main --release -o dist/wit-bind
    tests/wit_bind/official.sh "$1" "$2" dist/wit-bind-official

wit-bind-bench *args:
    blood build blood_libs.wit_bind.main --release -o dist/wit-bind
    python3 bench/wit_bind/run.py "$@"

# 公開用のタグ。引数なしでは前の公開からの変化を示すだけで、--bump で版を上げ、--push でタグを付ける。
tags *args:
    python3 tools/tags.py "$@"

test:
    blood test

check:
    blood check
    blood lint
