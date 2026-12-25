#!/bin/sh
# installs what web/build.sh needs, for hosts that run Amazon Linux 2023, such as Vercel.
set -eu
dnf install -y -q clang20 lld20 unzip
# older versions of bun, like the one Vercel has, can't read bun.lock.
curl -fsSL --retry 3 https://bun.sh/install | bash -s bun-v1.5.0
installer=$(mktemp)
curl -fsSL --retry 3 -o "$installer" https://github.com/anomalyco/blood/raw/HEAD/tools/install/install.sh
sh "$installer"
cd "$(dirname "$0")/.."
"$HOME/.blood/bin/blood" toolchain install "$(sed -n 's/.*toolchain: "\([^"]*\)".*/\1/p' workspace.blood)"
