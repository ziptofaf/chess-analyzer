#!/usr/bin/env bash
# Copy Stockfish JS+WASM into public/ so Vite ships them as static assets.
# Both loaders look for a sibling file literally named "stockfish.wasm",
# so we place each loader in its own subdirectory with the wasm renamed.

set -euo pipefail

cd "$(dirname "$0")/.."

SRC=node_modules/stockfish/bin
DST=public/stockfish

if [ ! -d "$SRC" ]; then
  echo "Stockfish package missing — run 'npm install' first." >&2
  exit 1
fi

rm -rf "$DST"
mkdir -p "$DST/single" "$DST/threaded"

cp "$SRC/stockfish-18-lite-single.js"   "$DST/single/stockfish.js"
cp "$SRC/stockfish-18-lite-single.wasm" "$DST/single/stockfish.wasm"
cp "$SRC/stockfish-18-lite.js"          "$DST/threaded/stockfish.js"
cp "$SRC/stockfish-18-lite.wasm"        "$DST/threaded/stockfish.wasm"
