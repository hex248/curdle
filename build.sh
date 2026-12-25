#!/bin/sh
# builds the command into build/curdle, and the browser page into build/web if bun is installed.
set -eu
cd "$(dirname "$0")"
PATH="$PATH:$HOME/.blood/bin"

if ! command -v blood >/dev/null; then
  echo "curdle needs Blood. Install it from https://github.com/anomalyco/blood, then run this again." >&2
  exit 1
fi

mkdir -p build
blood build curdle.cli.main --opt s --lto full -o build/curdle

if command -v bun >/dev/null; then
  ./web/build.sh
else
  echo "install bun to build the browser page too"
fi
