#!/usr/bin/env bash
# Reconstruit le paquet de Revforge dans vendor/revforge, depuis une copie de son dépôt (rien n'y est écrit) :
#   scripts/paquet.sh [dépôt] [révision]        (par défaut ../revforge, HEAD)
# Il faut Emscripten (~/emsdk, ou EMSDK), CMake, Ninja et Python 3, comme pour packages/revforge/build.sh.
set -euo pipefail

here="$(cd "$(dirname "$0")/.." && pwd)"
repo="$(cd "${1:-$here/../revforge}" && pwd)"
rev="${2:-HEAD}"
work="$(mktemp -d)"
trap 'rm -rf "$work"' EXIT
git -C "$repo" archive "$rev" | tar -x -C "$work"
if ! command -v emcmake >/dev/null 2>&1; then
    # shellcheck disable=SC1091
    source "${EMSDK:-$HOME/emsdk}/emsdk_env.sh" >/dev/null 2>&1
fi
"$work/packages/revforge/build.sh"
mkdir -p "$here/vendor/revforge"
for f in index.js index.d.ts worklet.js package.json revforge.wasm revforge-simd.wasm; do cp "$work/packages/revforge/$f" "$here/vendor/revforge/"; done
cp "$work/presets/presets.json" "$work/LICENSE" "$here/vendor/revforge/"
git -C "$repo" log -1 --format='%H %cs' "$rev" > "$here/vendor/revforge/SOURCE"
echo "vendor/revforge : $(cat "$here/vendor/revforge/SOURCE")"
