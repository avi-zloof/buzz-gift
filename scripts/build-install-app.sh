#!/usr/bin/env bash
# Build "Install Eitan-Buzz.app" — double-click OR drag-drop target for non-admin install.
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
OUT_DIR="${1:-$ROOT/scripts/templates/Install Eitan-Buzz.app}"
SCRIPT_SRC="$ROOT/scripts/templates/install-eitan-buzz.sh"
ICON_SRC="$ROOT/desktop/src-tauri/icons/icon.icns"

rm -rf "$OUT_DIR"
mkdir -p "$OUT_DIR/Contents/MacOS" "$OUT_DIR/Contents/Resources"

# Droplet-style launcher: accepts drops and open events, always installs sibling app.
cat > "$OUT_DIR/Contents/MacOS/Install Eitan-Buzz" <<'LAUNCHER'
#!/bin/bash
set -euo pipefail
DIR="$(cd "$(dirname "$0")" && pwd)"
exec "$DIR/install-eitan-buzz.sh"
LAUNCHER
cp "$SCRIPT_SRC" "$OUT_DIR/Contents/MacOS/install-eitan-buzz.sh"
chmod +x \
  "$OUT_DIR/Contents/MacOS/Install Eitan-Buzz" \
  "$OUT_DIR/Contents/MacOS/install-eitan-buzz.sh"

if [[ -f "$ICON_SRC" ]]; then
  cp "$ICON_SRC" "$OUT_DIR/Contents/Resources/AppIcon.icns"
fi

cat > "$OUT_DIR/Contents/Info.plist" <<'PLIST'
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>CFBundleDevelopmentRegion</key>
  <string>en</string>
  <key>CFBundleDisplayName</key>
  <string>Install Eitan-Buzz</string>
  <key>CFBundleExecutable</key>
  <string>Install Eitan-Buzz</string>
  <key>CFBundleIconFile</key>
  <string>AppIcon</string>
  <key>CFBundleIdentifier</key>
  <string>il.co.eitanmedical.buzz.dmg-install</string>
  <key>CFBundleInfoDictionaryVersion</key>
  <string>6.0</string>
  <key>CFBundleName</key>
  <string>Install Eitan-Buzz</string>
  <key>CFBundlePackageType</key>
  <string>APPL</string>
  <key>CFBundleShortVersionString</key>
  <string>1.0</string>
  <key>CFBundleVersion</key>
  <string>1</string>
  <key>LSMinimumSystemVersion</key>
  <string>12.0</string>
  <key>LSHighResolutionCapable</key>
  <true/>
  <key>CFBundleDocumentTypes</key>
  <array>
    <dict>
      <key>CFBundleTypeName</key>
      <string>Application</string>
      <key>CFBundleTypeRole</key>
      <string>Viewer</string>
      <key>LSItemContentTypes</key>
      <array>
        <string>com.apple.application-bundle</string>
        <string>com.apple.application</string>
      </array>
      <key>LSHandlerRank</key>
      <string>Owner</string>
    </dict>
  </array>
</dict>
</plist>
PLIST

# Mark as a droplet-friendly app so Finder treats drops like Applications.
/usr/bin/ditto "$OUT_DIR" "$OUT_DIR" >/dev/null 2>&1 || true
echo "Built installer app: $OUT_DIR"
