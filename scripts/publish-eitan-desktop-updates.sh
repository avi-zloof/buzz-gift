#!/usr/bin/env bash
# Copy Eitan Buzz desktop updater artifacts into the live relay web tree.
#
# Files land under BUZZ_WEB_DIR/assets/desktop-updates/ so the running relay
# serves them at /assets/desktop-updates/* without a relay binary change.
#
# Usage:
#   EITAN_UPDATER_ARCHIVE=/path/to/Eitan.Buzz_x.app.tar.gz \
#   EITAN_UPDATER_LATEST_JSON=/path/to/latest.json \
#   ./scripts/publish-eitan-desktop-updates.sh
#
# Environment:
#   BUZZ_WEB_DIR   relay static web root (default: parsed from ~/.buzz/relay.env)
#   EITAN_PUBLISH_ALLOW_DIVERGED=1  emergency: publish even if HEAD is not medical tip
#
# Refuses to copy latest.json unless HEAD is eitan/medical or a descendant of
# origin/eitan/medical that includes the current medical tip. See
# scripts/require-eitan-medical-publish.sh.
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
"$ROOT/scripts/require-eitan-medical-publish.sh"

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
  echo "error: set BUZZ_WEB_DIR or configure it in ~/.buzz/relay.env" >&2
  exit 1
}

WEB_DIR="$(resolve_buzz_web_dir)"
UPDATES_DIR="$WEB_DIR/assets/desktop-updates"
ARCHIVE="${EITAN_UPDATER_ARCHIVE:-}"
LATEST_JSON="${EITAN_UPDATER_LATEST_JSON:-}"

if [[ -z "$ARCHIVE" || -z "$LATEST_JSON" ]]; then
  echo "Usage: EITAN_UPDATER_ARCHIVE=... EITAN_UPDATER_LATEST_JSON=... $0" >&2
  exit 1
fi
if [[ ! -f "$ARCHIVE" ]]; then
  echo "error: archive not found: $ARCHIVE" >&2
  exit 1
fi
if [[ ! -f "$LATEST_JSON" ]]; then
  echo "error: latest.json not found: $LATEST_JSON" >&2
  exit 1
fi
if [[ ! -d "$WEB_DIR" ]]; then
  echo "error: BUZZ_WEB_DIR does not exist: $WEB_DIR" >&2
  exit 1
fi

mkdir -p "$UPDATES_DIR"
install -m 644 "$ARCHIVE" "$UPDATES_DIR/$(basename "$ARCHIVE")"
if [[ -f "${ARCHIVE}.sig" ]]; then
  install -m 644 "${ARCHIVE}.sig" "$UPDATES_DIR/$(basename "$ARCHIVE").sig"
fi
install -m 644 "$LATEST_JSON" "$UPDATES_DIR/latest.json"
INSTALLER="$ROOT/scripts/install-eitan-buzz.sh"
if [[ -f "$INSTALLER" ]]; then
  install -m 644 "$INSTALLER" "$UPDATES_DIR/install-eitan-buzz.sh"
fi

PUBLIC_BASE="${EITAN_UPDATER_ENDPOINT:-https://updates.aviz.co.il/assets/desktop-updates/latest.json}"
PUBLIC_BASE="${PUBLIC_BASE%/latest.json}"

echo "==> Published to $UPDATES_DIR"
echo "    latest.json -> $UPDATES_DIR/latest.json"
echo "    archive -> $UPDATES_DIR/$(basename "$ARCHIVE")"
if [[ -f "$UPDATES_DIR/install-eitan-buzz.sh" ]]; then
  echo "    installer -> $UPDATES_DIR/install-eitan-buzz.sh"
fi
echo ""
echo "Verify:"
echo "  curl -fsS ${PUBLIC_BASE}/latest.json"
echo "  curl -fsSI ${PUBLIC_BASE}/$(basename "$ARCHIVE")"
