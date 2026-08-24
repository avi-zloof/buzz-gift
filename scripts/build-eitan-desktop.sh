#!/usr/bin/env bash
# Build an unsigned Eitan Medical macOS desktop .app with Tauri auto-updater.
#
# Default does NOT emit or mount a DMG (that opens Finder's drag-to-Applications
# window). Supported first install is install-eitan-buzz.sh into ~/Applications.
#
# Usage:
#   ./scripts/build-eitan-desktop.sh
#   EITAN_PUBLISH_UPDATES=0 ./scripts/build-eitan-desktop.sh
#   EITAN_BUNDLE_DMG=1 ./scripts/build-eitan-desktop.sh
#
# Environment:
#   EITAN_MESH_LLM=1              include mesh-llm (Share Compute; much slower build)
#   EITAN_UPDATER_KEY             private key path (default: ~/.atrium/eitan-buzz-tauri-updater.key)
#   EITAN_UPDATER_ENDPOINT        public latest.json URL (default: updates.aviz.co.il/assets/desktop-updates/latest.json)
#   EITAN_PUBLISH_UPDATES=0       skip publish (default is 1: copy into BUZZ_WEB_DIR)
#   EITAN_PUBLISH_ALLOW_DIVERGED=1  emergency: publish even if HEAD is not medical tip
#   EITAN_BUNDLE_DMG=1            also emit a DMG (mounts Finder; rare)
#   EITAN_INSTALL_LOCAL=0         skip ~/Applications replace (default 0 in CI, 1 locally)
#   BUZZ_WEB_DIR                  live relay web root (default: from ~/.buzz/relay.env)
#
# Publish rule: EITAN_PUBLISH_UPDATES=1 is refused unless HEAD is eitan/medical
# or a descendant of origin/eitan/medical that is not missing the medical tip.
# See scripts/require-eitan-medical-publish.sh.
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$ROOT"

if [[ -f "$ROOT/bin/activate-hermit" ]]; then
  # shellcheck disable=SC1091
  . "$ROOT/bin/activate-hermit"
fi

if [[ "${EITAN_PUBLISH_UPDATES:-1}" == "1" ]]; then
  "$ROOT/scripts/require-eitan-medical-publish.sh"
fi

EITAN_UPDATER_KEY="${EITAN_UPDATER_KEY:-$HOME/.atrium/eitan-buzz-tauri-updater.key}"
EITAN_UPDATER_ENDPOINT="${EITAN_UPDATER_ENDPOINT:-https://updates.aviz.co.il/assets/desktop-updates/latest.json}"

if [[ ! -f "$EITAN_UPDATER_KEY" ]]; then
  echo "error: updater private key not found at $EITAN_UPDATER_KEY" >&2
  echo "       Generate with: (cd desktop && pnpm tauri signer generate -w \"$EITAN_UPDATER_KEY\" --ci)" >&2
  exit 1
fi
if [[ ! -f "${EITAN_UPDATER_KEY}.pub" ]]; then
  echo "error: updater public key not found at ${EITAN_UPDATER_KEY}.pub" >&2
  exit 1
fi

export TAURI_SIGNING_PRIVATE_KEY
TAURI_SIGNING_PRIVATE_KEY="$(tr -d '\n' < "$EITAN_UPDATER_KEY")"
export TAURI_SIGNING_PRIVATE_KEY_PATH="$EITAN_UPDATER_KEY"
export TAURI_SIGNING_PRIVATE_KEY_PASSWORD="${TAURI_SIGNING_PRIVATE_KEY_PASSWORD-}"
export BUZZ_UPDATER_PUBLIC_KEY
BUZZ_UPDATER_PUBLIC_KEY="$(tr -d '\n' < "${EITAN_UPDATER_KEY}.pub")"
export BUZZ_UPDATER_ENDPOINT="$EITAN_UPDATER_ENDPOINT"

export BUZZ_RELAY_URL="${BUZZ_RELAY_URL:-wss://buzz2.aviz.co.il}"
export VITE_DEFAULT_RELAY_URL="${VITE_DEFAULT_RELAY_URL:-$BUZZ_RELAY_URL}"
export VITE_AGENT_APP_TUNNEL_REGISTER_URL="${VITE_AGENT_APP_TUNNEL_REGISTER_URL:-https://atlas.aviz.co.il/api/tunnel/register}"
export BUZZ_BUILD_AUTO_CONNECT_DEFAULT_RELAY=1
# Unsigned employee builds must not read/write the login keychain identity.
# A new binary cannot use a previous `buzz-desktop` ACL without the login
# password (the macOS "password manager" dialog). Identity lives in
# Application Support `identity.key` instead.
export BUZZ_BUILD_IDENTITY_FILE_ONLY=1

VERSION="$(node -p "JSON.parse(require('fs').readFileSync('desktop/src-tauri/tauri.conf.json','utf8')).version")"

echo "==> Eitan desktop build"
echo "    version: $VERSION"
echo "    relay: $BUZZ_RELAY_URL"
echo "    auto-connect default relay: yes"
echo "    identity store: Application Support identity.key (no login keychain)"
echo "    updater endpoint: $BUZZ_UPDATER_ENDPOINT"

echo "==> Building sidecars (release)"
cargo build --release \
  -p buzz-acp \
  -p buzz-agent \
  -p buzz-backend-kubernetes \
  -p buzz-dev-mcp \
  -p git-credential-nostr \
  -p buzz-cli

echo "==> Bundling sidecars"
./scripts/bundle-sidecars.sh

FEATURES=()
if [[ "${EITAN_MESH_LLM:-0}" == "1" ]]; then
  echo "==> mesh-llm enabled (EITAN_MESH_LLM=1)"
  FEATURES+=(--features mesh-llm)
else
  echo "==> mesh-llm skipped (chat client only; set EITAN_MESH_LLM=1 to include Share Compute)"
fi

echo "==> Writing release updater config"
(
  cd desktop
  node scripts/build-release-config.mjs
)

BUNDLE_FLAGS=(--bundles app)
if [[ "${EITAN_BUNDLE_DMG:-0}" == "1" ]]; then
  echo "==> Building desktop app + DMG + updater artifacts (unsigned)"
  BUNDLE_FLAGS=(--bundles app,dmg)
else
  echo "==> Building desktop app + updater artifacts (no DMG / no Finder window)"
fi
(
  cd desktop
  if ((${#FEATURES[@]})); then
    pnpm tauri build --verbose --no-sign --config src-tauri/tauri.release.conf.json \
      "${BUNDLE_FLAGS[@]}" "${FEATURES[@]}"
  else
    pnpm tauri build --verbose --no-sign --config src-tauri/tauri.release.conf.json \
      "${BUNDLE_FLAGS[@]}"
  fi
)

BUNDLE_DIR="$ROOT/desktop/src-tauri/target/release/bundle"
MACOS_DIR="$BUNDLE_DIR/macos"
APP_BUNDLE="$MACOS_DIR/Eitan-Buzz.app"
if [[ ! -d "$APP_BUNDLE" ]]; then
  echo "error: app bundle not found: $APP_BUNDLE" >&2
  exit 1
fi

echo "==> Verifying tunnel registrar URL is embedded in the app bundle"
"$ROOT/scripts/verify-eitan-desktop-tunnel-registrar.sh" "$APP_BUNDLE"

DMG=""
if [[ "${EITAN_BUNDLE_DMG:-0}" == "1" ]]; then
  DMG="$(find "$BUNDLE_DIR/dmg" -name '*.dmg' -type f 2>/dev/null | head -1 || true)"
  if [[ -z "$DMG" ]]; then
    echo "error: no DMG found under $BUNDLE_DIR/dmg" >&2
    exit 1
  fi
fi

# Tauri always writes this unversioned updater archive for the bundle
# just produced. Do not `find | head` leftover Eitan.Buzz_0.7.* tarballs
# from earlier publishes — that republished 0.7.11 labeled as 0.7.12.
ARCHIVE="$MACOS_DIR/Eitan-Buzz.app.tar.gz"
if [[ ! -f "$ARCHIVE" ]]; then
  echo "error: updater archive not found: $ARCHIVE" >&2
  exit 1
fi

ARCHIVE_BASE="Eitan.Buzz_${VERSION}_aarch64.app.tar.gz"
RENAMED_ARCHIVE="$MACOS_DIR/$ARCHIVE_BASE"
cp -f "$ARCHIVE" "$RENAMED_ARCHIVE"
ARCHIVE="$RENAMED_ARCHIVE"

# Always re-sign. A leftover same-name .sig from a previous botched
# rename would otherwise skip signing and ship the wrong binary.
rm -f "${ARCHIVE}.sig"
echo "==> Signing updater archive"
(
  cd "$ROOT/desktop"
  unset TAURI_SIGNING_PRIVATE_KEY
  export TAURI_SIGNING_PRIVATE_KEY_PASSWORD="${TAURI_SIGNING_PRIVATE_KEY_PASSWORD-}"
  pnpm tauri signer sign -f "$EITAN_UPDATER_KEY" "$ARCHIVE"
)

SIG="${ARCHIVE}.sig"
if [[ ! -f "$SIG" ]]; then
  echo "error: updater signature not found: $SIG" >&2
  exit 1
fi

PUBLIC_ARCHIVE_URL="${EITAN_UPDATER_ENDPOINT%/latest.json}/${ARCHIVE_BASE}"
LATEST_JSON="$MACOS_DIR/latest.json"
bash "$ROOT/desktop/scripts/generate-oss-latest-json.sh" "$VERSION" \
  "darwin-aarch64:${SIG}:${PUBLIC_ARCHIVE_URL}" > "$LATEST_JSON"

echo ""
echo "==> App bundle: $APP_BUNDLE"
if [[ -n "$DMG" ]]; then
  echo "    DMG (not mounted): $DMG"
fi
echo "    Updater archive: $ARCHIVE"
echo "    Updater manifest: $LATEST_JSON"
echo "    Install: curl -fsSL https://updates.aviz.co.il/assets/desktop-updates/install-eitan-buzz.sh | bash"
echo "    Gatekeeper: unsigned build — Right-click the app → Open on first launch."

if [[ "${EITAN_PUBLISH_UPDATES:-1}" == "1" ]]; then
  echo "==> Publishing updater artifacts"
  EITAN_UPDATER_ARCHIVE="$ARCHIVE" \
    EITAN_UPDATER_LATEST_JSON="$LATEST_JSON" \
    "$ROOT/scripts/publish-eitan-desktop-updates.sh"
fi

if [[ -n "${CI:-}" || -n "${GITHUB_ACTIONS:-}" ]]; then
  DEFAULT_INSTALL_LOCAL=0
else
  DEFAULT_INSTALL_LOCAL=1
fi
if [[ "${EITAN_INSTALL_LOCAL:-$DEFAULT_INSTALL_LOCAL}" == "1" ]]; then
  echo "==> Replacing ~/Applications/Eitan-Buzz.app (not launching)"
  "$ROOT/scripts/install-eitan-desktop-local.sh" "$APP_BUNDLE"
fi
