#!/usr/bin/env bash
# Replace ~/Applications/Eitan-Buzz.app from a local Tauri app bundle.
#
# Used by scripts/build-eitan-desktop.sh when EITAN_INSTALL_LOCAL=1.
# Quits a running copy, ditto's the new bundle, clears quarantine, and
# does NOT launch the app (auto-open races keychain and shows SSO).
#
# Usage:
#   ./scripts/install-eitan-desktop-local.sh [path-to-Eitan-Buzz.app]
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
SRC="${1:-$ROOT/desktop/src-tauri/target/release/bundle/macos/Eitan-Buzz.app}"
DEST="${HOME}/Applications/Eitan-Buzz.app"

if [[ ! -d "$SRC" ]]; then
  echo "error: app bundle not found: $SRC" >&2
  exit 1
fi

quit_existing() {
  osascript -e 'tell application id "il.co.eitanmedical.buzz" to quit' 2>/dev/null || true
  osascript -e 'tell application "Eitan-Buzz" to quit' 2>/dev/null || true
  osascript -e 'tell application "buzz-desktop" to quit' 2>/dev/null || true
  sleep 1
  pkill -TERM -x "Eitan-Buzz" 2>/dev/null || true
  pkill -TERM -x "buzz-desktop" 2>/dev/null || true
}

process_running() {
  pgrep -x "Eitan-Buzz" >/dev/null 2>&1 || pgrep -x "buzz-desktop" >/dev/null 2>&1
}

echo "==> Quitting running Eitan-Buzz (if any)"
quit_existing

deadline=$((SECONDS + 20))
while process_running; do
  if ((SECONDS >= deadline)); then
    echo "error: Eitan-Buzz / buzz-desktop still running after quit" >&2
    exit 1
  fi
  sleep 0.2
done
# Extra settle time after death so ditto does not race a dying process.
sleep 2

echo "==> Installing ${SRC} -> ${DEST}"
mkdir -p "$(dirname "$DEST")"
rm -rf "$DEST"
/usr/bin/ditto "$SRC" "$DEST"
/usr/bin/xattr -dr com.apple.quarantine "$DEST" 2>/dev/null || true

echo "==> Installed ${DEST}"
echo "    Open it yourself so the existing SSO session is kept."
echo "    Do not open a DMG; supported install is:"
echo "    curl -fsSL https://updates.aviz.co.il/assets/desktop-updates/install-eitan-buzz.sh | bash"
