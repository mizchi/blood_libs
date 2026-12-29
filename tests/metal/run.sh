#!/usr/bin/env bash
# Tests and benchmarks that need a Metal device stay out of the default Blood workspace.
set -euo pipefail
cd "$(dirname "$0")/../.."
root=$PWD
[[ $(uname) == Darwin ]] || { echo 'Metal needs macOS.' >&2; exit 1; }
packages=(metal metal_mps metal_window game_loop)
case ${1:-} in
    test) ;;
    bench) packages+=(wgpu blas blas_wgpu); bash tools/setup-wgpu.sh ;;
    demo) packages+=(png) ;;
    *) echo "usage: $0 test|bench|demo [--frames N|--shot]" >&2; exit 2 ;;
esac
tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT
mkdir "$tmp/pkgs"
echo 'Workspace { members: ["pkgs/*"], toolchain: "0.0.26" }' > "$tmp/workspace.blood"
for pkg in "${packages[@]}"; do
    cp -R "pkgs/$pkg" "$tmp/pkgs/"
done
if [[ $1 == bench ]]; then
    mkdir "$tmp/pkgs/metal_bench"
    cp tests/metal/{package,bench}.blood "$tmp/pkgs/metal_bench/"
    cd "$tmp"
    blood build metal_bench.main -o "$tmp/bench" --opt 3
    "$tmp/bench"
elif [[ $1 == demo ]]; then
    cp -R tests/metal/demo "$tmp/pkgs/metal_demo"
    cd "$tmp"
    blood build metal_demo.main -o "$tmp/demo" --opt 3
    if [[ ${2:-} == --shot ]]; then
        "$tmp/demo" --shot > "$tmp/cube.png"
        mkdir -p "$root/dist/metal"
        cp "$tmp/cube.png" "$root/dist/metal/"
        echo "Wrote dist/metal/cube.png"
    else
        "$tmp/demo" "${@:2}"
    fi
else
    for pkg in metal metal_mps metal_window; do
        cp tests/metal/"$pkg"/*.blood "$tmp/pkgs/$pkg/"
    done
    cat tests/metal/metal_window/events.m >> "$tmp/pkgs/metal_window/shim.m"
    cd "$tmp"
    # Metal の検証を有効にし、誤った呼び出しを異常終了にする。
    MTL_DEBUG_LAYER=1 BLOOD_NO_VERDICT_CACHE=1 blood test --engine native
fi
