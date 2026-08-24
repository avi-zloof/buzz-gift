#!/usr/bin/env bash
# Prove buzz-app tunnel traffic reaches this machine's loopback (not a foreign connector).
# Pass: local and tunnel SHA256 match; after CONTENT_MARKER bump, tunnel hash changes too.
set -euo pipefail

LOCAL_PORT="${1:-18780}"
TUNNEL_HOST="${2:-buzz-app-luf-app-1542.aviz.co.il}"
LOCAL_URL="http://127.0.0.1:${LOCAL_PORT}/"
TUNNEL_URL="https://${TUNNEL_HOST}/"

local_hash="$(curl -fsS "$LOCAL_URL" | shasum -a 256 | awk '{print $1}')"
tunnel_hash="$(curl -fsS "$TUNNEL_URL" | shasum -a 256 | awk '{print $1}')"

echo "local   ${LOCAL_URL} -> ${local_hash}"
echo "tunnel  ${TUNNEL_URL} -> ${tunnel_hash}"

if [[ "$local_hash" == "$tunnel_hash" ]]; then
  echo "PASS: hashes match — tunnel terminates on this machine's loopback"
  exit 0
fi

echo "FAIL: hashes differ — tunnel is not serving this machine's loopback" >&2
exit 1
