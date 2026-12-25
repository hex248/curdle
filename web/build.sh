#!/bin/sh
# builds the browser page into build/web.
set -eu
cd "$(dirname "$0")/.."
# web/install.sh puts bun in the first folder and clang in the last.
PATH="$HOME/.bun/bin:$PATH:$HOME/.blood/bin:/usr/lib64/llvm20/bin"
# the version workspace.blood asks for, which newer versions of Blood refuse to switch to by themselves.
BLOOD_TOOLCHAIN=$(sed -n 's/.*toolchain: "\([^"]*\)".*/\1/p' workspace.blood)
export BLOOD_TOOLCHAIN

rm -rf build/web
mkdir -p build/web
blood build curdle.web --cdylib --target wasm32-unknown-unknown -o build/web/curdle.wasm
(cd web && bun install --frozen-lockfile)
bun build web/index.html --outdir build/web --minify
cp web/fonts/LICENSE-CORMORANT build/web/
cp web/node_modules/three/LICENSE build/web/LICENSE-THREE
