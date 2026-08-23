#!/usr/bin/env bash
# Public curl installer for Eitan-Buzz Desktop.
#
#   curl -fsSL https://updates.aviz.co.il/assets/desktop-updates/install-eitan-buzz.sh | bash
#   curl -fsSL .../install-eitan-buzz.sh | bash -s -- --reset
#   curl -fsSL .../install-eitan-buzz.sh | bash -s -- --no-open
#
# Desktop always opens work-email SSO until a completed SSO session exists
# (buzz-sso-completed.v1). A boot-generated key or leftover community does not
# skip that screen.
# Eitan builds keep the human identity in Application Support identity.key.
# They never read the login keychain `buzz-desktop` item, so install does not
# ask for the Keychain / password-manager password.
# --reset clears WebKit community/session state only. It does not wipe
# Application Support identity.key. Use --reset to clear a completed SSO
# session and re-offer email/code.
# --no-open installs without launching (use for rebuilds; keeps SSO session).
set -euo pipefail

UPDATES_BASE="${EITAN_UPDATES_BASE:-https://updates.aviz.co.il/assets/desktop-updates}"
INSTALL_DIR="${HOME}/Applications"
APP_NAME="Eitan-Buzz.app"
BUNDLE_ID="il.co.eitanmedical.buzz"
RESET=0
NO_OPEN=0

for arg in "$@"; do
  case "$arg" in
    --reset) RESET=1 ;;
    --no-open) NO_OPEN=1 ;;
    -h|--help)
      echo "Usage: install-eitan-buzz.sh [--reset] [--no-open]"
      exit 0
      ;;
  esac
done

if [[ "$RESET" == "1" ]]; then
  echo "==> Resetting WebKit community state (identity kept)"
  rm -rf "${HOME}/Library/WebKit/${BUNDLE_ID}"
  rm -rf "${HOME}/Library/Caches/${BUNDLE_ID}"
fi

TMP="$(mktemp -d "${TMPDIR:-/tmp}/eitan-buzz-install.XXXXXX")"
cleanup() { rm -rf "$TMP"; }
trap cleanup EXIT

echo "==> Fetching ${UPDATES_BASE}/latest.json"
curl -fsS "${UPDATES_BASE}/latest.json" > "$TMP/latest.json"
if ! python3 -c 'import json,sys; json.load(open(sys.argv[1]))' "$TMP/latest.json"; then
  echo "error: latest.json is not JSON (updates host may be serving the chat SPA)" >&2
  exit 1
fi
EXPECTED_VERSION="$(python3 -c 'import json,sys; print(json.load(open(sys.argv[1])).get("version") or "")' "$TMP/latest.json")"
echo "==> latest.json version ${EXPECTED_VERSION:-unknown}"

echo "==> Quitting any running Eitan-Buzz (old binary still shows the Keychain dialog)"
osascript -e 'tell application "Eitan-Buzz" to quit' >/dev/null 2>&1 || true
killall "Eitan-Buzz" >/dev/null 2>&1 || true
killall buzz-desktop >/dev/null 2>&1 || true
sleep 1

ARCHIVE_URL="$(python3 - "$TMP/latest.json" <<'PY'
import json, sys
manifest = json.load(open(sys.argv[1]))
platforms = manifest.get("platforms") or {}
entry = platforms.get("darwin-aarch64") or next(iter(platforms.values()), None)
if not entry or not entry.get("url"):
    raise SystemExit("latest.json has no darwin-aarch64 url")
print(entry["url"])
PY
)"

ARCHIVE_NAME="$(basename "${ARCHIVE_URL%%\?*}")"
echo "==> Downloading ${ARCHIVE_NAME}"
curl -fL --progress-bar "$ARCHIVE_URL" -o "$TMP/$ARCHIVE_NAME"

echo "==> Installing to ${INSTALL_DIR}/${APP_NAME}"
mkdir -p "$INSTALL_DIR"
rm -rf "$INSTALL_DIR/$APP_NAME"
tar -xzf "$TMP/$ARCHIVE_NAME" -C "$TMP"
EXTRACTED="$(find "$TMP" -maxdepth 2 -name "$APP_NAME" -type d | head -1 || true)"
if [[ -z "$EXTRACTED" ]]; then
  echo "error: archive did not contain ${APP_NAME}" >&2
  exit 1
fi
/usr/bin/ditto "$EXTRACTED" "$INSTALL_DIR/$APP_NAME"
/usr/bin/xattr -dr com.apple.quarantine "$INSTALL_DIR/$APP_NAME" 2>/dev/null || true
INSTALLED_VERSION="$(/usr/libexec/PlistBuddy -c 'Print :CFBundleShortVersionString' "$INSTALL_DIR/$APP_NAME/Contents/Info.plist" 2>/dev/null || true)"
echo "==> Installed ${INSTALL_DIR}/${APP_NAME} (${INSTALLED_VERSION:-unknown})"
if [[ -n "$EXPECTED_VERSION" && "$INSTALLED_VERSION" != "$EXPECTED_VERSION" ]]; then
  echo "error: installed version ${INSTALLED_VERSION} does not match latest.json ${EXPECTED_VERSION}" >&2
  exit 1
fi
if [[ "$NO_OPEN" != "1" ]]; then
  open -n "$INSTALL_DIR/$APP_NAME"
fi
if [[ "$NO_OPEN" == "1" ]]; then
  echo "    Open it yourself so the existing SSO session is kept."
fi
