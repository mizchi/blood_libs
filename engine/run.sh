#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."
mode=$1
shift
bash tools/setup-wgpu.sh
tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT
export XDG_RUNTIME_DIR=${XDG_RUNTIME_DIR:-$tmp}
sample=engine/assets/tidegate.glb
blood build engine.main --frozen --opt 3 -o "$tmp/tidegate"
case "$mode" in
    play) "$tmp/tidegate" "$@" ;;
    shot)
        mkdir -p dist/wgpu
        "$tmp/tidegate" "${2:-$sample}" --shot "${1:-0}" > "$tmp/shot.png"
        cp "$tmp/shot.png" dist/wgpu/tidegate.png
        echo "Wrote dist/wgpu/tidegate.png"
        ;;
    bench-scene) "$tmp/tidegate" --bench-scene ;;
    test)
        "$tmp/tidegate" "$sample" --check
        "$tmp/tidegate" engine/tests/room.glb --check --room
        "$tmp/tidegate" "$sample" --shot 95 > "$tmp/shot.png"
        test -s "$tmp/shot.png"
        ;;
    smoke)
        if [[ $(uname) != Darwin && -z ${DISPLAY:-} ]]; then
            xvfb-run -a "$tmp/tidegate" "$sample" --smoke
        else
            "$tmp/tidegate" "$sample" --smoke
        fi
        ;;
    *) exit 2 ;;
esac
