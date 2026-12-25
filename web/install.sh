#!/bin/sh
# installs what web/build.sh needs, for hosts that run Amazon Linux 2023, such as Vercel.
set -eu
dnf install -y -q clang20 lld20
installer=$(mktemp)
curl -fsSL --retry 3 -o "$installer" https://github.com/anomalyco/blood/raw/HEAD/tools/install/install.sh
sh "$installer"
cd "$(dirname "$0")/.."
"$HOME/.blood/bin/blood" toolchain install "$(sed -n 's/.*toolchain: "\([^"]*\)".*/\1/p' workspace.blood)"
