#!/usr/bin/env bash
# Copy Eitan Buzz desktop updater artifacts into the live relay web tree.
#
# Files land under BUZZ_WEB_DIR/assets/desktop-updates/ so the running relay
# serves them at /assets/desktop-updates/* without a relay binary change.
#
# Safety: local size checks run before latest.json is written. Public GET/Range
# verification (with retries) runs after latest.json so a CDN/origin mismatch
# cannot pass on disk alone. HEAD content-length is not trusted — it returns 0
# on updates.aviz.co.il while GET returns full objects.
#
# Usage:
#   EITAN_UPDATER_ARCHIVE=/path/to/Eitan.Buzz_x.app.tar.gz \
#   EITAN_UPDATER_LATEST_JSON=/path/to/latest.json \
#   ./scripts/publish-eitan-desktop-updates.sh
#
# Environment:
#   BUZZ_WEB_DIR                          relay static web root (default: ~/.buzz/relay.env)
#   EITAN_UPDATER_MIN_BYTES               minimum artifact size (default: 1048576 = 1 MiB)
#   EITAN_UPDATER_SKIP_PUBLIC_VERIFY=1    skip public URL poll (unit tests only)
#   EITAN_UPDATER_PUBLIC_VERIFY_ATTEMPTS  retries (default: 12)
#   EITAN_UPDATER_PUBLIC_VERIFY_INTERVAL  seconds between retries (default: 5)
#   EITAN_PUBLISH_ALLOW_DIVERGED=1        emergency: publish even if HEAD is not medical tip
#
# Refuses to copy latest.json unless HEAD is eitan/medical or a descendant of
# origin/eitan/medical that includes the current medical tip. See
# scripts/require-eitan-medical-publish.sh.
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
"$ROOT/scripts/require-eitan-medical-publish.sh"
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
  echo "error: set BUZZ_WEB_DIR or configure it in ~/.buzz/relay.env" >&2
  exit 1
}

WEB_DIR="$(resolve_buzz_web_dir)"
UPDATES_DIR="$WEB_DIR/assets/desktop-updates"
ARCHIVE="${EITAN_UPDATER_ARCHIVE:-}"
LATEST_JSON="${EITAN_UPDATER_LATEST_JSON:-}"
MIN_BYTES="${EITAN_UPDATER_MIN_BYTES:-1048576}"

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

assert_artifact_size "$ARCHIVE" "$MIN_BYTES" "source archive"

MANIFEST_BASENAMES=()
while IFS= read -r name; do
  [[ -n "$name" ]] && MANIFEST_BASENAMES+=("$name")
done < <(manifest_artifact_basenames "$LATEST_JSON")

ARCHIVE_BASE="$(basename "$ARCHIVE")"
if [[ ${#MANIFEST_BASENAMES[@]} -eq 0 ]]; then
  echo "error: latest.json has no platform archive URLs" >&2
  exit 1
fi
found_archive=0
for name in "${MANIFEST_BASENAMES[@]}"; do
  if [[ "$name" == "$ARCHIVE_BASE" ]]; then
    found_archive=1
    break
  fi
done
if [[ "$found_archive" -ne 1 ]]; then
  echo "error: archive basename $ARCHIVE_BASE is not referenced in latest.json" >&2
  echo "       manifest lists: ${MANIFEST_BASENAMES[*]}" >&2
  exit 1
fi

mkdir -p "$UPDATES_DIR"
install -m 644 "$ARCHIVE" "$UPDATES_DIR/$ARCHIVE_BASE"
if [[ -f "${ARCHIVE}.sig" ]]; then
  install -m 644 "${ARCHIVE}.sig" "$UPDATES_DIR/${ARCHIVE_BASE}.sig"
fi

INSTALLER="$ROOT/scripts/install-eitan-buzz.sh"
if [[ -f "$INSTALLER" ]]; then
  install -m 644 "$INSTALLER" "$UPDATES_DIR/install-eitan-buzz.sh"
fi

if [[ -n "${EITAN_UPDATER_DMG:-}" ]]; then
  if [[ ! -f "$EITAN_UPDATER_DMG" ]]; then
    echo "error: DMG not found: $EITAN_UPDATER_DMG" >&2
    exit 1
  fi
  assert_artifact_size "$EITAN_UPDATER_DMG" "$MIN_BYTES" "source DMG"
  install -m 644 "$EITAN_UPDATER_DMG" "$UPDATES_DIR/$(basename "$EITAN_UPDATER_DMG")"
  install -m 644 "$EITAN_UPDATER_DMG" "$UPDATES_DIR/Eitan-Buzz.dmg"
fi

verify_updates_dir_artifacts "$UPDATES_DIR" "$LATEST_JSON" "$MIN_BYTES"

# Manifest is written last so a failed local copy never advertises a broken release.
install -m 644 "$LATEST_JSON" "$UPDATES_DIR/latest.json"

if [[ "${EITAN_UPDATER_SKIP_PUBLIC_VERIFY:-0}" != "1" ]]; then
  echo "==> Verifying public updater URLs (GET/Range, with retries)"
  if ! verify_public_manifest_artifacts "$UPDATES_DIR/latest.json" "$MIN_BYTES"; then
    echo "error: public verification failed after publishing latest.json" >&2
    echo "       Run: ./scripts/verify-eitan-desktop-updates-public.sh" >&2
    echo "       On Atlas, compare disk vs GET:" >&2
    echo "         ls -la $UPDATES_DIR" >&2
    echo "         curl -fsS -o /dev/null -w '%{size_download}\\n' <url-from-latest.json>" >&2
    exit 1
  fi
fi

PUBLIC_BASE="${EITAN_UPDATER_ENDPOINT:-https://updates.aviz.co.il/assets/desktop-updates/latest.json}"
PUBLIC_BASE="${PUBLIC_BASE%/latest.json}"

echo "==> Published to $UPDATES_DIR"
echo "    archive -> $UPDATES_DIR/$ARCHIVE_BASE"
if [[ -f "$UPDATES_DIR/${ARCHIVE_BASE}.sig" ]]; then
  echo "    signature -> $UPDATES_DIR/${ARCHIVE_BASE}.sig"
fi
if [[ -f "$UPDATES_DIR/install-eitan-buzz.sh" ]]; then
  echo "    installer -> $UPDATES_DIR/install-eitan-buzz.sh"
fi
echo "    latest.json -> $UPDATES_DIR/latest.json (written before public verify)"
echo ""
echo "Verify:"
echo "  ./scripts/verify-eitan-desktop-updates-public.sh"
echo "  curl -fsS -o /dev/null -w '%{size_download}\\n' ${PUBLIC_BASE}/$(basename "$ARCHIVE")"
