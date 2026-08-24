#!/usr/bin/env bash
# Verify updater artifacts are fetchable at the public URLs in latest.json.
#
# Uses GET/Range (not HEAD — HEAD returns content-length: 0 on updates.aviz.co.il
# while GET returns the full object). Polls with retries for CDN/origin lag.
#
# Usage:
#   ./scripts/verify-eitan-desktop-updates-public.sh
#   EITAN_UPDATER_LATEST_JSON=/path/to/latest.json ./scripts/verify-eitan-desktop-updates-public.sh
#   BUZZ_WEB_DIR=... ./scripts/verify-eitan-desktop-updates-public.sh
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
# shellcheck source=scripts/publish-eitan-desktop-updates-lib.sh
source "$ROOT/scripts/publish-eitan-desktop-updates-lib.sh"

resolve_buzz_web_dir() {
  if [[ -n "${BUZZ_WEB_DIR:-}" ]]; then
    printf '%s\n' "$BUZZ_WEB_DIR"
    return
  fi
  local relay_env="$HOME/.buzz/relay.env"
  if [[ -f "$relay_env" ]]; then
    local parsed
    parsed="$(grep -E '^BUZZ_WEB_DIR=' "$relay_env" | tail -1 | cut -d= -f2- || true)"
    if [[ -n "$parsed" ]]; then
      printf '%s\n' "$parsed"
      return
    fi
  fi
  echo "error: set BUZZ_WEB_DIR or EITAN_UPDATER_LATEST_JSON" >&2
  exit 1
}

MANIFEST="${EITAN_UPDATER_LATEST_JSON:-}"
if [[ -z "$MANIFEST" ]]; then
  WEB_DIR="$(resolve_buzz_web_dir)"
  MANIFEST="$WEB_DIR/assets/desktop-updates/latest.json"
fi
MIN_BYTES="${EITAN_UPDATER_MIN_BYTES:-1048576}"

if [[ ! -f "$MANIFEST" ]]; then
  echo "error: manifest not found: $MANIFEST" >&2
  exit 1
fi

echo "==> Verifying public updater artifacts from $MANIFEST"
verify_public_manifest_artifacts "$MANIFEST" "$MIN_BYTES"
echo "==> Public updater verification passed"
