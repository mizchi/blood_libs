#!/usr/bin/env bash
# Only the static library goes on the link path. A sibling .so would take precedence.
set -euo pipefail
cd "$(dirname "$0")/.."
version=v29.0.1.1
case $(uname -sm) in
    'Linux x86_64')
        target=linux-x86_64
        checksum=(sha256sum)
        sha256=95a4d90c071005a98d03eab348beaa6b07e16eb00d1dcdb9f8348f75eb97ec5a ;;
    'Darwin arm64')
        target=macos-aarch64
        checksum=(shasum -a 256)
        sha256=a5797a37b1adf720bcd5dcffb291edbbd5b7b14be0a3874c28e6393a655a7a3e ;;
    *) echo 'The bundled wgpu-native setup requires Linux x86_64 or macOS arm64.' >&2; exit 1 ;;
esac
gpu=pkgs/wgpu/vendor
window=pkgs/wgpu_glfw/vendor
sdk=${WGPU_NATIVE_DIR:-}
if [[ -z $sdk && ( $(cat "$gpu/.version" 2>/dev/null || true) != "$version" ||
    ! -f $gpu/include/webgpu/wgpu.h || ! -f $gpu/include/webgpu/webgpu.h || ! -f $gpu/lib/libwgpu_native.a ) ]]; then
    tmp=$(mktemp -d)
    trap 'rm -rf "$tmp"' EXIT
    curl -fsSL --retry 3 -o "$tmp/sdk.zip" \
        "https://github.com/gfx-rs/wgpu-native/releases/download/$version/wgpu-$target-release.zip"
    echo "$sha256  $tmp/sdk.zip" | "${checksum[@]}" -c -
    unzip -q "$tmp/sdk.zip" -d "$tmp"
    sdk=$tmp
fi
if [[ -n $sdk && ! $sdk -ef $gpu ]]; then
    mkdir -p "$gpu/include/webgpu" "$gpu/lib"
    cp "$sdk"/include/webgpu/{webgpu,wgpu}.h "$gpu/include/webgpu/"
    cp "$sdk/lib/libwgpu_native.a" "$gpu/lib/"
    echo "$version" > "$gpu/.version"
fi

# The window is in a separate package so offscreen apps need no GLFW or AppKit.
mkdir -p "$window/include/webgpu" "$window/lib"
cp "$gpu"/include/webgpu/*.h "$window/include/webgpu/"
if [[ -n ${GLFW_DIR:-} && ! $GLFW_DIR -ef $window ]]; then
    mkdir -p "$window/include/GLFW"
    cp "$GLFW_DIR"/include/GLFW/{glfw3,glfw3native}.h "$window/include/GLFW/"
    cp "$GLFW_DIR/lib/libglfw.a" "$window/lib/"
fi
