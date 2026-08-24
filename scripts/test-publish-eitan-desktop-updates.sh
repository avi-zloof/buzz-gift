#!/usr/bin/env bash
# Regression tests for scripts/publish-eitan-desktop-updates.sh
set -euo pipefail

repo_root="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
publish="$repo_root/scripts/publish-eitan-desktop-updates.sh"
lib="$repo_root/scripts/publish-eitan-desktop-updates-lib.sh"
tmp="$(mktemp -d)"
trap 'rm -rf "$tmp"' EXIT

failures=0
fail() {
  printf 'FAIL: %s\n' "$1" >&2
  failures=$((failures + 1))
}
pass() {
  printf 'ok: %s\n' "$1"
}

WEB_DIR="$tmp/web"
UPDATES_DIR="$WEB_DIR/assets/desktop-updates"
mkdir -p "$UPDATES_DIR"

make_archive() {
  local path="$1"
  local bytes="$2"
  python3 - "$path" "$bytes" <<'PY'
import sys
path, nbytes = sys.argv[1], int(sys.argv[2])
with open(path, "wb") as f:
    f.write(b"x" * nbytes)
PY
}

make_manifest() {
  local path="$1"
  local version="$2"
  local archive_name="$3"
  local archive_url="$4"
  cat > "$path" <<EOF
{
  "version": "$version",
  "notes": "Buzz v$version",
  "pub_date": "2026-08-24T00:00:00Z",
  "platforms": {
    "darwin-aarch64": {
      "signature": "dGVzdA==",
      "url": "$archive_url"
    }
  }
}
EOF
}

ARCHIVE="$tmp/Eitan.Buzz_0.7.10_aarch64.app.tar.gz"
MANIFEST="$tmp/latest.json"
make_archive "$ARCHIVE" 2000000
make_manifest "$MANIFEST" "0.7.10" "$(basename "$ARCHIVE")" \
  "https://updates.aviz.co.il/assets/desktop-updates/$(basename "$ARCHIVE")"

BUZZ_WEB_DIR="$WEB_DIR" \
  EITAN_UPDATER_ARCHIVE="$ARCHIVE" \
  EITAN_UPDATER_LATEST_JSON="$MANIFEST" \
  EITAN_UPDATER_SKIP_PUBLIC_VERIFY=1 \
  bash "$publish" >/dev/null

if [[ ! -f "$UPDATES_DIR/latest.json" ]]; then
  fail "successful publish must write latest.json"
else
  pass "successful publish writes latest.json"
fi
if [[ ! -f "$UPDATES_DIR/$(basename "$ARCHIVE")" ]]; then
  fail "successful publish must copy archive"
else
  pass "successful publish copies archive"
fi

ZERO_ARCHIVE="$tmp/zero.app.tar.gz"
: > "$ZERO_ARCHIVE"
ZERO_MANIFEST="$tmp/latest-zero.json"
make_manifest "$ZERO_MANIFEST" "0.7.11" "$(basename "$ZERO_ARCHIVE")" \
  "https://updates.aviz.co.il/assets/desktop-updates/$(basename "$ZERO_ARCHIVE")"
if BUZZ_WEB_DIR="$WEB_DIR" \
  EITAN_UPDATER_ARCHIVE="$ZERO_ARCHIVE" \
  EITAN_UPDATER_LATEST_JSON="$ZERO_MANIFEST" \
  EITAN_UPDATER_SKIP_PUBLIC_VERIFY=1 \
  bash "$publish" >/dev/null 2>&1; then
  fail "zero-byte source archive must fail publish"
else
  pass "zero-byte source archive fails publish"
fi

# Range/GET size helper: HEAD content-length 0 must not count as success.
# shellcheck source=scripts/publish-eitan-desktop-updates-lib.sh
source "$lib"
HTTP_WEB="$tmp/http-web"
HTTP_UPDATES="$HTTP_WEB/assets/desktop-updates"
mkdir -p "$HTTP_UPDATES"
HTTP_ARCHIVE="$tmp/http.app.tar.gz"
make_archive "$HTTP_ARCHIVE" 2000000
install -m 644 "$HTTP_ARCHIVE" "$HTTP_UPDATES/$(basename "$HTTP_ARCHIVE")"
port="$(python3 - <<'PY'
import socket
s = socket.socket()
s.bind(("127.0.0.1", 0))
print(s.getsockname()[1])
s.close()
PY
)"
python3 -m http.server "$port" --bind 127.0.0.1 --directory "$HTTP_WEB" >/dev/null 2>&1 &
server_pid=$!
sleep 0.3
test_url="http://127.0.0.1:${port}/assets/desktop-updates/$(basename "$HTTP_ARCHIVE")"
head_len="$(curl -fsSI "$test_url" | awk 'tolower($1) == "content-length:" {print $2; exit}' | tr -d '\r')"
size="$(http_public_object_size "$test_url" || true)"
kill "$server_pid" 2>/dev/null || true
wait "$server_pid" 2>/dev/null || true
if [[ "$head_len" == "0" || -z "$head_len" ]]; then
  pass "fixture allows misleading HEAD (content-length=${head_len:-empty})"
else
  pass "fixture HEAD content-length=${head_len}"
fi
if [[ "$size" -ge 1048576 ]]; then
  pass "http_public_object_size uses GET/Range, not HEAD"
else
  fail "http_public_object_size must report full object size via GET/Range (got ${size:-empty})"
fi
truncate -s 0 "$HTTP_UPDATES/$(basename "$HTTP_ARCHIVE")"
python3 -m http.server "$port" --bind 127.0.0.1 --directory "$HTTP_WEB" >/dev/null 2>&1 &
server_pid=$!
sleep 0.3
size="$(http_public_object_size "$test_url" 2>/dev/null || echo 0)"
kill "$server_pid" 2>/dev/null || true
wait "$server_pid" 2>/dev/null || true
if [[ "$size" -lt 1048576 ]]; then
  pass "http_public_object_size rejects zero-byte GET body"
else
  fail "http_public_object_size must reject zero-byte GET body"
fi

if [[ "$failures" -gt 0 ]]; then
  printf '%d failure(s)\n' "$failures" >&2
  exit 1
fi
printf 'all publish-eitan-desktop-updates guard checks passed\n'
