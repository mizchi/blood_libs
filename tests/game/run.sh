#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/../.."
root=$PWD
mode=${1:-play}
shift || true
case "$mode" in
    audio) packages=(geom3d game_audio audio_native) ;;
    model)
        bash tools/setup-wgpu.sh
        packages=(geom3d game_loop maxrects raster2d scene3d wgpu render_graph wgpu_render png gltf gltf_render)
        if [[ $# == 0 ]]; then set -- ../kagura/examples/assets/model_assets/assets/test_scene.glb; fi
        ;;
    play|shot|test)
        bash tools/setup-wgpu.sh
        packages=(assets ttf cff outline game_text game_loop game_app scene geom3d game_audio audio_native maxrects raster2d scene3d wgpu wgpu_glfw render_graph wgpu_render metal metal_window png)
        ;;
    *) echo 'expected play, shot, test, audio or model' >&2; exit 2 ;;
esac
if [[ $mode != model ]]; then bash tools/setup-audio.sh; fi
tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT
export XDG_RUNTIME_DIR=${XDG_RUNTIME_DIR:-$tmp}
mkdir "$tmp/pkgs"
echo 'Workspace { members: ["pkgs/*"], toolchain: "0.0.26" }' > "$tmp/workspace.blood"
for pkg in "${packages[@]}"; do
    cp -R "pkgs/$pkg" "$tmp/pkgs/"
done
if [[ $mode == audio ]]; then
    cp -R tests/game/audio "$tmp/pkgs/audio_test"
    cd "$tmp"
    blood test pkgs/audio_test --engine native
    exit
fi
example=lantern
if [[ $mode == model ]]; then example=model; fi
cp -R "tests/game/$example" "$tmp/pkgs/"
cd "$tmp"
if [[ $mode == test ]]; then
    blood test pkgs/lantern --engine native
    exit
fi
blood build "$example.main" -o "$tmp/$example" --opt 3
cd "$root"
if [[ $mode == model ]]; then
    mkdir -p dist/wgpu
    "$tmp/model" "$@" > "$tmp/model.png"
    cp "$tmp/model.png" dist/wgpu/model.png
    echo "Wrote dist/wgpu/model.png"
elif [[ $mode == shot ]]; then
    mkdir -p dist/wgpu
    "$tmp/lantern" --shot "$@" > "$tmp/lantern.png"
    cp "$tmp/lantern.png" dist/wgpu/lantern.png
    echo "Wrote dist/wgpu/lantern.png"
else
    "$tmp/lantern" "$@"
fi
