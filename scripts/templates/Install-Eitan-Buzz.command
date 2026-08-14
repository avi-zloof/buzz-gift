#!/bin/bash
# Install Eitan-Buzz to ~/Applications (no administrator password required).
set -euo pipefail

APP_NAME="Eitan-Buzz.app"
INSTALL_DIR="${HOME}/Applications"
SOURCE_DIR="$(cd "$(dirname "$0")" && pwd)"
SOURCE_APP="${SOURCE_DIR}/${APP_NAME}"
TARGET_APP="${INSTALL_DIR}/${APP_NAME}"

if [[ ! -d "$SOURCE_APP" ]]; then
  osascript -e 'display alert "Eitan-Buzz installer" message "Could not find Eitan-Buzz.app on this disk. Re-download the DMG and try again." as critical'
  exit 1
fi

mkdir -p "$INSTALL_DIR"

if [[ -d "$TARGET_APP" ]]; then
  rm -rf "$TARGET_APP"
fi

echo "Installing Eitan-Buzz to ${INSTALL_DIR}..."
ditto "$SOURCE_APP" "$TARGET_APP"
xattr -dr com.apple.quarantine "$TARGET_APP" 2>/dev/null || true

echo "Launching Eitan-Buzz..."
open "$TARGET_APP"

osascript -e "display notification \"Installed to ${INSTALL_DIR}\" with title \"Eitan-Buzz\""
