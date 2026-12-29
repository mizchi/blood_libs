#!/usr/bin/env bash
# Keep tests that require a native driver out of the default Blood workspace.
set -euo pipefail
cd "$(dirname "$0")/../.."
root=$PWD
packages=(game_loop maxrects raster2d geom3d scene3d wgpu render_graph wgpu_render)
case ${1:-} in
    headless) tests=(wgpu wgpu_render blas_wgpu); packages+=(blas blas_wgpu) ;;
    compute)  tests=(blas_wgpu); packages=(wgpu blas blas_wgpu) ;;
    compute-bench) tests=(); packages=(wgpu blas blas_wgpu) ;;
    window)   tests=(wgpu_glfw game_app); packages+=(wgpu_glfw game_app metal metal_window) ;;
    bench)    tests=() ;;
    demo)
        if [[ $# -gt 2 || ( $# -eq 2 && $2 != --bench ) ]]; then
            echo "usage: $0 demo [--bench]" >&2
            exit 2
        fi
        tests=()
        packages+=(png)
        ;;
    *) echo "usage: $0 headless|window|demo|bench|compute|compute-bench" >&2; exit 2 ;;
esac
bash tools/setup-wgpu.sh
tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT
export XDG_RUNTIME_DIR=${XDG_RUNTIME_DIR:-$tmp}
mkdir "$tmp/pkgs"
echo 'Workspace { members: ["pkgs/*"], toolchain: "0.0.26" }' > "$tmp/workspace.blood"
for pkg in "${packages[@]}"; do
    cp -R "pkgs/$pkg" "$tmp/pkgs/"
done
for pkg in "${tests[@]}"; do
    cp tests/wgpu/"$pkg"/*.blood "$tmp/pkgs/$pkg/"
done
if [[ $1 == window ]]; then
    cat tests/wgpu/wgpu_glfw/input.c >> "$tmp/pkgs/wgpu_glfw/surface.c"
    cat tests/wgpu/wgpu_glfw/input.m >> "$tmp/pkgs/metal_window/shim.m"
    if [[ $(uname) == Darwin ]]; then
        # Vulkan は macOS にない。
        sed -i '' 's/backend: .Vulkan/backend: .Auto/' "$tmp/pkgs/wgpu_glfw/window_tests.blood"
    fi
fi
if [[ $1 == bench || $1 == compute-bench ]]; then
    pkg=wgpu_bench
    if [[ $1 == compute-bench ]]; then pkg=compute_bench; fi
    cp -R "tests/wgpu/$1" "$tmp/pkgs/$pkg"
    cd "$tmp"
    blood build "$pkg.main" -o "$tmp/bench" --opt 3
    "$tmp/bench"
elif [[ $1 == demo ]]; then
    mkdir "$tmp/pkgs/wgpu_demo"
    cp tests/wgpu/{package,demo}.blood "$tmp/pkgs/wgpu_demo/"
    cd "$tmp"
    blood build wgpu_demo.main -o "$tmp/beacon" --opt 3
    "$tmp/beacon" "${@:2}" > "$tmp/beacon.png"
    "$tmp/beacon" --post-fx "${@:2}" > "$tmp/beacon-postfx.png"
    mkdir -p "$root/dist/wgpu"
    cp "$tmp/beacon.png" "$tmp/beacon-postfx.png" "$root/dist/wgpu/"
    echo "Wrote dist/wgpu/beacon.png and dist/wgpu/beacon-postfx.png"
else
    cd "$tmp"
    for pkg in "${tests[@]}"; do
        if [[ $1 == window && $(uname) != Darwin && -z ${DISPLAY:-} ]]; then
            xvfb-run -a blood test "pkgs/$pkg" --engine native
        else
            blood test "pkgs/$pkg" --engine native
        fi
    done
fi
