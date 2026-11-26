#!/usr/bin/env bash
# Copy the built prototype to the folder ezgym-proto.dufresne.fun serves (LAN/WireGuard, PocketID).
set -euo pipefail
here="$(cd "$(dirname "$0")" && pwd)"
dest="${EZGYM_PROTO_DIR:-$HOME/repos/ezgym-v2/prototypes}"
cp "$here/dist/workout-session.html" "$dest/workout-session.html"
echo "deployed to $dest/workout-session.html"
