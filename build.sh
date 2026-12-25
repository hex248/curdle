#!/bin/sh
# builds the command into build/curdle, and the browser page into build/web if bun is installed.
set -eu
cd "$(dirname "$0")"
PATH="$PATH:$HOME/.blood/bin"

if ! command -v blood >/dev/null; then
  echo "curdle needs Blood. Install it from https://github.com/anomalyco/blood, then run this again." >&2
  exit 1
fi

rm -rf build/web
mkdir -p build/web
blood build curdle.cli.main --opt s --lto full -o build/curdle

if command -v bun >/dev/null; then
  blood build curdle.web --cdylib --target wasm32-unknown-unknown -o build/web/curdle.wasm
  (cd web && bun install --frozen-lockfile --silent)
  bun build web/index.html --outdir build/web --minify
  cp web/fonts/LICENSE-CORMORANT build/web/
  cp web/node_modules/three/LICENSE build/web/LICENSE-THREE
else
  echo "install bun to build the browser page too"
fi
