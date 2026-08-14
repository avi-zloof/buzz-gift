#!/usr/bin/env bash
# Post-process a Tauri-built Eitan-Buzz DMG for non-admin installs.
#
# - Removes the /Applications drop-link (requires admin for many employees)
# - Adds Install Eitan-Buzz.app (double-click OR drag the app onto it)
# - Repositions Finder icons + applies Retina DMG background
#
# Usage:
#   ./scripts/postprocess-eitan-dmg.sh <path-to.dmg> [app-bundle-name-without-.app]

set -euo pipefail

if [[ $# -lt 1 || $# -gt 2 ]]; then
  echo "Usage: $0 <path-to-dmg> [AppName]" >&2
  exit 2
fi

DMG_PATH="$1"
APP_BASENAME="${2:-Eitan-Buzz}"
APP_NAME="${APP_BASENAME}.app"
INSTALLER_NAME="Install Eitan-Buzz.app"

[[ -f "$DMG_PATH" ]] || { echo "Missing DMG: $DMG_PATH" >&2; exit 1; }

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
BACKGROUND="$ROOT/desktop/src-tauri/icons/dmg-background.png"
BUILD_INSTALL="$ROOT/scripts/build-install-app.sh"

if [[ "${POSTPROCESS_DRY_RUN:-0}" == "1" ]]; then
  echo "DRY RUN: would post-process $DMG_PATH"
  echo "  remove: Applications -> /Applications symlink"
  echo "  add:    $INSTALLER_NAME (drag-or-double-click)"
  echo "  expect: $APP_NAME on volume"
  echo "  layout: app @(180,360), installer @(480,360)"
  exit 0
fi

# Refresh artwork + installer app packaging.
python3 "$ROOT/scripts/generate-eitan-dmg-background.py"
bash "$BUILD_INSTALL" "$ROOT/scripts/templates/$INSTALLER_NAME"
STAGED_INSTALLER="$ROOT/scripts/templates/$INSTALLER_NAME"

WORK_DIR="$(mktemp -d -t eitan-dmg-post)"
MOUNT_POINT="$WORK_DIR/mount"
RW_DMG="$WORK_DIR/work.dmg"
OUT_DMG="$WORK_DIR/output.dmg"
MOUNTED="false"

cleanup() {
  if [[ "$MOUNTED" == "true" ]]; then
    hdiutil detach "$MOUNT_POINT" -force >/dev/null 2>&1 || true
  fi
  rm -rf "$WORK_DIR"
}
trap cleanup EXIT

mkdir -p "$MOUNT_POINT"
hdiutil convert "$DMG_PATH" -format UDRW -o "$RW_DMG" -ov >/dev/null
# Grow a bit so installer + background fit comfortably.
hdiutil resize -size 200m "$RW_DMG" >/dev/null 2>&1 || true
hdiutil attach "$RW_DMG" -nobrowse -readwrite -noverify -mountpoint "$MOUNT_POINT" >/dev/null
MOUNTED="true"
# Prefer volume name from the mount itself (stable with custom mountpoints).
VOLUME_NAME="$(/usr/sbin/diskutil info "$MOUNT_POINT" 2>/dev/null | awk -F': *' '/Volume Name/{print $2; exit}')"
VOLUME_NAME="${VOLUME_NAME:-Eitan-Buzz}"
echo "Mounted volume name: $VOLUME_NAME"

if [[ ! -d "$MOUNT_POINT/$APP_NAME" ]]; then
  echo "error: expected app bundle $APP_NAME on DMG volume; found:" >&2
  ls -la "$MOUNT_POINT" >&2
  exit 1
fi

# Remove admin trap + stale installer forms.
rm -rf "$MOUNT_POINT/Applications" \
  "$MOUNT_POINT/Install Eitan-Buzz.command" \
  "$MOUNT_POINT/$INSTALLER_NAME"

# Background for Finder.
mkdir -p "$MOUNT_POINT/.background"
cp "$BACKGROUND" "$MOUNT_POINT/.background/background.png"

# Installer app.
/usr/bin/ditto "$STAGED_INSTALLER" "$MOUNT_POINT/$INSTALLER_NAME"
chmod -R a+rX "$MOUNT_POINT/$INSTALLER_NAME"
echo "Added $INSTALLER_NAME"

# Bless icon layout + background via Finder (use POSIX mount path).
osascript <<EOF || true
set mountPath to POSIX file "$MOUNT_POINT"
tell application "Finder"
  open mountPath
  set theWindow to container window of (mountPath as alias)
  set current view of theWindow to icon view
  set toolbar visible of theWindow to false
  set statusbar visible of theWindow to false
  set the bounds of theWindow to {200, 120, 860, 652}
  set opts to the icon view options of theWindow
  set arrangement of opts to not arranged
  set icon size of opts to 96
  try
    set background picture of opts to file ".background:background.png" of (mountPath as alias)
  end try
  try
    set position of item "$APP_NAME" of (mountPath as alias) to {180, 360}
  end try
  try
    set position of item "$INSTALLER_NAME" of (mountPath as alias) to {480, 360}
  end try
  close theWindow
  open mountPath
  delay 0.5
  update (mountPath as alias) without registering applications
  delay 0.5
  close every window
end tell
EOF

sync
hdiutil detach "$MOUNT_POINT" >/dev/null
MOUNTED="false"

hdiutil convert "$RW_DMG" -format UDZO -imagekey zlib-level=9 -o "$OUT_DMG" -ov >/dev/null
mv "$OUT_DMG" "$DMG_PATH"
echo "Post-processed DMG: $DMG_PATH"
echo "  Drag $APP_NAME onto $INSTALLER_NAME  —  or double-click $INSTALLER_NAME"
