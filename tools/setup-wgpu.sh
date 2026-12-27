#!/usr/bin/env bash
# Only the static library goes on the link path. A sibling .so would take precedence.
set -euo pipefail
cd "$(dirname "$0")/.."
if [[ $(uname -sm) != 'Linux x86_64' ]]; then
    echo 'The bundled wgpu-native setup requires Linux x86_64.' >&2
    exit 1
fi

version=v29.0.1.1
sha256=95a4d90c071005a98d03eab348beaa6b07e16eb00d1dcdb9f8348f75eb97ec5a
gpu=pkgs/wgpu/vendor
window=pkgs/wgpu_glfw/vendor
sdk=${WGPU_NATIVE_DIR:-}
if [[ -z $sdk && ( $(cat "$gpu/.version" 2>/dev/null || true) != "$version" ||
    ! -f $gpu/include/webgpu/wgpu.h || ! -f $gpu/include/webgpu/webgpu.h || ! -f $gpu/lib/libwgpu_native.a ) ]]; then
    tmp=$(mktemp -d)
    trap 'rm -rf "$tmp"' EXIT
    curl -fsSL --retry 3 -o "$tmp/sdk.zip" \
        "https://github.com/gfx-rs/wgpu-native/releases/download/$version/wgpu-linux-x86_64-release.zip"
    echo "$sha256  $tmp/sdk.zip" | sha256sum -c -
    unzip -q "$tmp/sdk.zip" -d "$tmp"
    sdk=$tmp
fi
if [[ -n $sdk && ! $sdk -ef $gpu ]]; then
    mkdir -p "$gpu/include/webgpu" "$gpu/lib"
    cp "$sdk"/include/webgpu/{webgpu,wgpu}.h "$gpu/include/webgpu/"
    cp "$sdk/lib/libwgpu_native.a" "$gpu/lib/"
    echo "$version" > "$gpu/.version"
fi

# The X11 surface is in a separate package so offscreen apps need no GLFW.
mkdir -p "$window/include/webgpu" "$window/lib"
cp "$gpu"/include/webgpu/*.h "$window/include/webgpu/"
if [[ -n ${GLFW_DIR:-} && ! $GLFW_DIR -ef $window ]]; then
    mkdir -p "$window/include/GLFW"
    cp "$GLFW_DIR"/include/GLFW/{glfw3,glfw3native}.h "$window/include/GLFW/"
    cp "$GLFW_DIR/lib/libglfw.a" "$window/lib/"
fi
