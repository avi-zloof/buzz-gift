#!/usr/bin/env bash
# Install user LaunchAgents that keep INT-1370 demo origins alive on Luf (:18780, :18781).
# Stages assets under ~/Library/Application Support (LaunchAgents cannot read ~/Documents).
#
# Usage:
#   ./desktop/scripts/install-int1370-luf-origins-launchd.sh
#   ./desktop/scripts/install-int1370-luf-origins-launchd.sh uninstall
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
STAGE_DIR="${HOME}/Library/Application Support/com.eitanmedical.buzz/int1370-origins"
LOG_DIR="${HOME}/Library/Logs/buzz-int1370-origins"
AGENT_DIR="${HOME}/Library/LaunchAgents"
PYTHON="/usr/bin/python3"
SERVER="${STAGE_DIR}/int1370-serve-static.py"
PAGE1="${STAGE_DIR}/int1370-path1-page.html"
PAGE2="${STAGE_DIR}/int1370-path2-demo.html"

labels=(
  "com.eitanmedical.buzz.int1370-luf-origin-18780"
  "com.eitanmedical.buzz.int1370-luf-origin-18781"
)

unload_all() {
  for label in "${labels[@]}"; do
    launchctl bootout "gui/$(id -u)/${label}" 2>/dev/null || \
      launchctl unload "$AGENT_DIR/${label}.plist" 2>/dev/null || true
  done
}

write_plist() {
  local label="$1"
  local port="$2"
  local page="$3"
  local out="$AGENT_DIR/${label}.plist"
  cat >"$out" <<EOF
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>Label</key>
  <string>${label}</string>
  <key>ProgramArguments</key>
  <array>
    <string>${PYTHON}</string>
    <string>${SERVER}</string>
    <string>${port}</string>
    <string>${page}</string>
  </array>
  <key>WorkingDirectory</key>
  <string>${STAGE_DIR}</string>
  <key>RunAtLoad</key>
  <true/>
  <key>KeepAlive</key>
  <true/>
  <key>StandardOutPath</key>
  <string>${LOG_DIR}/origin-${port}.log</string>
  <key>StandardErrorPath</key>
  <string>${LOG_DIR}/origin-${port}.err.log</string>
</dict>
</plist>
EOF
  echo "wrote $out"
}

stage_assets() {
  mkdir -p "$STAGE_DIR"
  install -m 0755 "$SCRIPT_DIR/int1370-serve-static.py" "$SERVER"
  install -m 0644 "$SCRIPT_DIR/int1370-path1-page.html" "$PAGE1"
  install -m 0644 "$SCRIPT_DIR/int1370-path2-demo.html" "$PAGE2"
  echo "staged assets under $STAGE_DIR"
}

if [[ "${1:-}" == "uninstall" ]]; then
  unload_all
  rm -f "$AGENT_DIR/com.eitanmedical.buzz.int1370-luf-origin-18780.plist" \
        "$AGENT_DIR/com.eitanmedical.buzz.int1370-luf-origin-18781.plist"
  echo "uninstalled INT-1370 Luf origin LaunchAgents (staged assets kept at $STAGE_DIR)"
  exit 0
fi

if [[ ! -x "$PYTHON" ]]; then
  echo "error: $PYTHON not found" >&2
  exit 1
fi

mkdir -p "$LOG_DIR" "$AGENT_DIR"
stage_assets
unload_all

write_plist "${labels[0]}" 18780 "$PAGE1"
write_plist "${labels[1]}" 18781 "$PAGE2"

for label in "${labels[@]}"; do
  launchctl bootstrap "gui/$(id -u)" "$AGENT_DIR/${label}.plist"
done

sleep 2
for port in 18780 18781; do
  code="$(curl -sS -o /dev/null -w '%{http_code}' "http://127.0.0.1:${port}/" || echo 000)"
  echo "origin :${port} -> HTTP ${code}"
done
