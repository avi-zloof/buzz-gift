#!/bin/bash
# Installer body for Install Eitan-Buzz.app (double-click or drag-drop).
set -euo pipefail

APP_NAME="Eitan-Buzz.app"
INSTALL_DIR="${HOME}/Applications"
TARGET_APP="${INSTALL_DIR}/${APP_NAME}"

HERE="$(cd "$(dirname "$0")" && pwd)"
# Contents/MacOS → Contents → Install.app → DMG volume root
VOLUME_ROOT="$(cd "${HERE}/../../.." && pwd)"
SOURCE_APP="${VOLUME_ROOT}/${APP_NAME}"

if [[ ! -d "$SOURCE_APP" ]]; then
  # Fallback: sibling of a loose script
  ALT="$(cd "${HERE}" && pwd)/../${APP_NAME}"
  if [[ -d "$ALT" ]]; then
    SOURCE_APP="$(cd "$(dirname "$ALT")" && pwd)/$(basename "$ALT")"
  fi
fi

if [[ ! -d "$SOURCE_APP" ]]; then
  osascript <<'EOF'
display alert "Eitan-Buzz" message "Could not find Eitan-Buzz.app on this disk. Re-download the DMG and try again." as critical
EOF
  exit 1
fi

mkdir -p "$INSTALL_DIR"
rm -rf "$TARGET_APP"
/usr/bin/ditto "$SOURCE_APP" "$TARGET_APP"
/usr/bin/xattr -dr com.apple.quarantine "$TARGET_APP" 2>/dev/null || true
open "$TARGET_APP"

osascript <<EOF
display notification "Installed to ${INSTALL_DIR}" with title "Eitan-Buzz"
EOF
