#!/usr/bin/env bash
# Fail if the Eitan desktop frontend or bundle does not embed the tunnel registrar URL.
#
# Usage:
#   scripts/verify-eitan-desktop-tunnel-registrar.sh
#   scripts/verify-eitan-desktop-tunnel-registrar.sh path/to/Eitan-Buzz.app
#   scripts/verify-eitan-desktop-tunnel-registrar.sh path/to/Eitan-Buzz.dmg
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
NEEDLE="${VITE_AGENT_APP_TUNNEL_REGISTER_URL:-https://atlas.aviz.co.il/api/tunnel/register}"
# Minified bundles may split strings; match the stable host + path fragment.
FRAGMENT="atlas.aviz.co.il/api/tunnel/register"

search_tree() {
  local dir="$1"
  if command -v rg >/dev/null 2>&1; then
    rg -Fq "$FRAGMENT" "$dir" 2>/dev/null
    return
  fi
  grep -Frq "$FRAGMENT" "$dir" 2>/dev/null
}

search_binary() {
  local bin="$1"
  if command -v rg >/dev/null 2>&1; then
    rg -Fq "$FRAGMENT" "$bin" >/dev/null 2>&1
    return
  fi
  # grep -q closes the pipe early (SIGPIPE → 141 under pipefail); match on first hit.
  strings "$bin" 2>/dev/null | grep -F "$FRAGMENT" | head -1 | grep -q .
}

verify_app_bundle() {
  local app="$1"
  local desktop_bin="$app/Contents/MacOS/buzz-desktop"
  if [[ -f "$desktop_bin" ]] && search_binary "$desktop_bin"; then
    echo "ok: tunnel registrar URL found in $desktop_bin"
    return 0
  fi
  local resources="$app/Contents/Resources"
  if [[ -d "$resources/dist" ]] && search_tree "$resources/dist"; then
    echo "ok: tunnel registrar URL found under $resources/dist"
    return 0
  fi
  echo "error: tunnel registrar URL not found in app bundle: $app" >&2
  return 1
}

TARGET="${1:-}"

if [[ -z "$TARGET" ]]; then
  DIST="$ROOT/desktop/dist"
  if [[ ! -d "$DIST" ]]; then
    echo "error: $DIST missing — run desktop build first" >&2
    exit 1
  fi
  if search_tree "$DIST"; then
    echo "ok: tunnel registrar URL found in desktop/dist"
    exit 0
  fi
  echo "error: tunnel registrar URL not found in desktop/dist" >&2
  exit 1
fi

if [[ "$TARGET" == *.dmg ]]; then
  MOUNT="$(hdiutil attach -readonly -nobrowse "$TARGET" | awk '/\/Volumes\// {print $3; exit}')"
  trap 'hdiutil detach "$MOUNT" -quiet 2>/dev/null || true' EXIT
  APP="$(find "$MOUNT" -maxdepth 1 -name '*.app' -print -quit)"
  if [[ -z "$APP" ]]; then
    echo "error: no .app in DMG: $TARGET" >&2
    exit 1
  fi
  verify_app_bundle "$APP"
elif [[ -d "$TARGET" && "$TARGET" == *.app ]]; then
  verify_app_bundle "$TARGET"
else
  echo "error: expected .app bundle or .dmg, got: $TARGET" >&2
  exit 1
fi
