#!/usr/bin/env bash
# Shared helpers for scripts/publish-eitan-desktop-updates.sh
set -euo pipefail

assert_artifact_size() {
  local path="$1"
  local min_bytes="$2"
  local label="${3:-artifact}"
  if [[ ! -f "$path" ]]; then
    echo "error: $label not found: $path" >&2
    return 1
  fi
  local size
  size="$(wc -c < "$path" | tr -d ' ')"
  if [[ "$size" -lt "$min_bytes" ]]; then
    echo "error: $label is too small (${size} bytes < ${min_bytes} bytes): $path" >&2
    return 1
  fi
}

manifest_artifact_basenames() {
  local manifest_path="$1"
  python3 - "$manifest_path" <<'PY'
import json
import sys
import urllib.parse

manifest = json.load(open(sys.argv[1]))
platforms = manifest.get("platforms") or {}
seen = []
for entry in platforms.values():
    url = (entry or {}).get("url") or ""
    if not url:
        continue
    name = urllib.parse.unquote(url.rstrip("/").split("/")[-1].split("?")[0])
    if name and name not in seen:
        seen.append(name)
for name in seen:
    print(name)
PY
}

verify_updates_dir_artifacts() {
  local updates_dir="$1"
  local manifest_path="$2"
  local min_bytes="$3"
  local missing=0
  while IFS= read -r name; do
    [[ -z "$name" ]] && continue
    local path="$updates_dir/$name"
    if ! assert_artifact_size "$path" "$min_bytes" "published artifact $name"; then
      missing=1
    fi
  done < <(manifest_artifact_basenames "$manifest_path")
  if [[ "$missing" -ne 0 ]]; then
    echo "error: one or more manifest artifacts failed local size checks under $updates_dir" >&2
    return 1
  fi
}

http_content_length() {
  local url="$1"
  curl -fsSI "$url" | awk 'tolower($1) == "content-length:" { print $2; exit }' | tr -d '\r'
}

verify_updates_dir_http() {
  local web_dir="$1"
  local updates_dir="$2"
  local manifest_path="$3"
  local min_bytes="$4"
  local rel_prefix="${updates_dir#"$web_dir"}"
  rel_prefix="${rel_prefix#/}"

  local port
  port="$(python3 - <<'PY'
import socket
s = socket.socket()
s.bind(("127.0.0.1", 0))
print(s.getsockname()[1])
s.close()
PY
)"

  python3 -m http.server "$port" --bind 127.0.0.1 --directory "$web_dir" >/dev/null 2>&1 &
  local server_pid=$!
  local failed=0
  cleanup() {
    kill "$server_pid" 2>/dev/null || true
    wait "$server_pid" 2>/dev/null || true
  }
  trap cleanup RETURN
  sleep 0.3

  while IFS= read -r name; do
    [[ -z "$name" ]] && continue
    local url="http://127.0.0.1:${port}/${rel_prefix}/${name}"
    local length
    length="$(http_content_length "$url" || true)"
    if [[ -z "$length" ]]; then
      echo "error: HTTP HEAD for $url did not return content-length" >&2
      failed=1
      continue
    fi
    if [[ "$length" -lt "$min_bytes" ]]; then
      echo "error: HTTP served $url is too small (${length} bytes < ${min_bytes} bytes)" >&2
      failed=1
    fi
  done < <(manifest_artifact_basenames "$manifest_path")

  if [[ "$failed" -ne 0 ]]; then
    echo "error: HTTP verification failed for one or more updater artifacts" >&2
    return 1
  fi
}
