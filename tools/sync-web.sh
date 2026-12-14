#!/usr/bin/env bash
# Copy the web front end (web/) into the iPad app package (FM1Skiff.swiftpm/Web), which must hold real files, not a
# link: Swift Playgrounds on the iPad opens the package on its own. Run after changing anything in web/.
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
DEST="$ROOT/FM1Skiff.swiftpm/Web"
rm -rf "$DEST"
mkdir -p "$DEST"
cp -R "$ROOT/web/." "$DEST/"
rm -f "$DEST/icons/icon-1024.png"                 # the app's icon is in Assets.xcassets
echo "copied web/ -> FM1Skiff.swiftpm/Web ($(du -sh "$DEST" | cut -f1))"
