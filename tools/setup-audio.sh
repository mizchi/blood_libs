#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."
dest=pkgs/audio_native/vendor
version=0.11.24
digest=c029554572ae71a94b7825ef1ab9bd7e646344a79e2e852a03f8b18e428c1443
checksum=(sha256sum)
if [[ $(uname) == Darwin ]]; then checksum=(shasum -a 256); fi
verify() { echo "$digest  $1" | "${checksum[@]}" --check --status; }
if [[ -f $dest/miniaudio.h ]] && verify "$dest/miniaudio.h"; then exit 0; fi
mkdir -p "$dest"
tmp=$(mktemp "$dest/header.XXXXXX")
trap 'rm -f "$tmp"' EXIT
header=${MINIAUDIO_HEADER:-../kagura/deps/miniaudio/miniaudio.h}
if [[ -f $header ]] && verify "$header"; then
    cp "$header" "$tmp"
else
    curl -fsSL --retry 3 -o "$tmp" "https://raw.githubusercontent.com/mackron/miniaudio/$version/miniaudio.h"
fi
verify "$tmp" || { echo "miniaudio.h checksum mismatch" >&2; exit 1; }
mv "$tmp" "$dest/miniaudio.h"
