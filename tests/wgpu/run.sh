#!/usr/bin/env bash
# Keep tests that require a native driver out of the default Blood workspace.
set -euo pipefail
cd "$(dirname "$0")/../.."
root=$PWD
packages=(game_loop maxrects raster2d geom3d scene3d wgpu wgpu_render)
case ${1:-} in
    headless) tests=(wgpu wgpu_render) ;;
    window)   tests=(wgpu_glfw); packages+=(wgpu_glfw) ;;
    bench)    tests=() ;;
    demo)     tests=(); packages+=(png) ;;
    *) echo "usage: $0 headless|window|demo|bench" >&2; exit 2 ;;
esac
bash tools/setup-wgpu.sh
tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT
export XDG_RUNTIME_DIR=${XDG_RUNTIME_DIR:-$tmp}
mkdir "$tmp/pkgs"
echo 'Workspace { members: ["pkgs/*"], toolchain: "0.0.25" }' > "$tmp/workspace.blood"
for pkg in "${packages[@]}"; do
    cp -R "pkgs/$pkg" "$tmp/pkgs/"
done
for pkg in "${tests[@]}"; do
    cp tests/wgpu/"$pkg"/*.blood "$tmp/pkgs/$pkg/"
done
if [[ $1 == bench ]]; then
    cp -R tests/wgpu/bench "$tmp/pkgs/wgpu_bench"
    cd "$tmp"
    blood build wgpu_bench.main -o "$tmp/bench" --opt 3
    "$tmp/bench"
elif [[ $1 == demo ]]; then
    mkdir "$tmp/pkgs/wgpu_demo"
    cp tests/wgpu/{package,demo}.blood "$tmp/pkgs/wgpu_demo/"
    cd "$tmp"
    blood build wgpu_demo.main -o "$tmp/beacon" --opt 3
    "$tmp/beacon" > "$tmp/beacon.png"
    mkdir -p "$root/dist/wgpu"
    cp "$tmp/beacon.png" "$root/dist/wgpu/"
    echo "Wrote dist/wgpu/beacon.png"
else
    cd "$tmp"
    for pkg in "${tests[@]}"; do
        if [[ $1 == window && -z ${DISPLAY:-} ]]; then
            xvfb-run -a blood test "pkgs/$pkg" --engine native
        else
            blood test "pkgs/$pkg" --engine native
        fi
    done
fi
