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

manifest_artifact_urls() {
  local manifest_path="$1"
  python3 - "$manifest_path" <<'PY'
import json
import sys

manifest = json.load(open(sys.argv[1]))
platforms = manifest.get("platforms") or {}
seen = []
for entry in platforms.values():
    url = (entry or {}).get("url") or ""
    if url and url not in seen:
        seen.append(url)
for url in seen:
    print(url)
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

# Do not use HEAD content-length — updates.aviz.co.il returns content-length: 0 on
# HEAD while GET/Range return the full object (verified 2026-08-24 from Luf).
http_public_object_size() {
  local url="$1"
  local total=""
  total="$(
    curl -fsSI -r 0-0 "$url" 2>/dev/null \
      | awk 'tolower($0) ~ /^content-range:/ { split($0, parts, "/"); gsub(/\r/, "", parts[2]); print parts[2]; exit }' \
      | tr -d ' '
  )"
  if [[ "$total" =~ ^[0-9]+$ ]]; then
    printf '%s\n' "$total"
    return 0
  fi
  curl -fsS -o /dev/null -w '%{size_download}' "$url"
}

verify_public_manifest_artifacts() {
  local manifest_path="$1"
  local min_bytes="$2"
  local attempts="${EITAN_UPDATER_PUBLIC_VERIFY_ATTEMPTS:-12}"
  local interval="${EITAN_UPDATER_PUBLIC_VERIFY_INTERVAL:-5}"
  local failed=0

  while IFS= read -r url; do
    [[ -z "$url" ]] && continue
    local attempt=1
    while true; do
      local size=""
      size="$(http_public_object_size "$url" 2>/dev/null || echo 0)"
      if [[ "$size" =~ ^[0-9]+$ && "$size" -ge "$min_bytes" ]]; then
        echo "ok: public artifact $url -> ${size} bytes (attempt ${attempt}/${attempts})"
        break
      fi
      if [[ "$attempt" -ge "$attempts" ]]; then
        echo "error: public artifact $url is too small (${size:-unknown} bytes < ${min_bytes} bytes) after ${attempts} attempts" >&2
        echo "       Do not treat HEAD content-length as truth — use GET/Range (see scripts/verify-eitan-desktop-updates-public.sh)." >&2
        failed=1
        break
      fi
      echo "warn: public artifact $url returned ${size:-unknown} bytes (attempt ${attempt}/${attempts}); CDN/origin may be stale — retrying in ${interval}s..." >&2
      sleep "$interval"
      attempt=$((attempt + 1))
    done
  done < <(manifest_artifact_urls "$manifest_path")

  if [[ "$failed" -ne 0 ]]; then
    return 1
  fi
}
