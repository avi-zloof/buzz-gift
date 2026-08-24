#!/usr/bin/env bash
# Keep the INT-1370 agent App cloudflared connector alive on Luf (connect-local-aviz).
# Uses ~/.buzz/agent-app-tunnel.token — same path Desktop 0.7.10 ensure_running() reads.
# Desktop detects an external connector via pgrep and will not spawn a duplicate.
#
# Usage:
#   ./desktop/scripts/install-int1370-luf-agent-app-connector-launchd.sh
#   ./desktop/scripts/install-int1370-luf-agent-app-connector-launchd.sh uninstall
set -euo pipefail

LABEL="com.eitanmedical.buzz.int1370-agent-app-connector"
AGENT_DIR="${HOME}/Library/LaunchAgents"
LOG_DIR="${HOME}/Library/Logs/buzz-int1370-connector"
TOKEN_FILE="${HOME}/.buzz/agent-app-tunnel.token"
CLOUDFLARED="${CLOUDFLARED:-${HOME}/homebrew/bin/cloudflared}"

if [[ "${1:-}" == "uninstall" ]]; then
  launchctl bootout "gui/$(id -u)/${LABEL}" 2>/dev/null || \
    launchctl unload "${AGENT_DIR}/${LABEL}.plist" 2>/dev/null || true
  rm -f "${AGENT_DIR}/${LABEL}.plist"
  echo "uninstalled ${LABEL}"
  exit 0
fi

if [[ ! -x "${CLOUDFLARED}" ]]; then
  CLOUDFLARED="$(command -v cloudflared || true)"
fi
if [[ -z "${CLOUDFLARED}" || ! -x "${CLOUDFLARED}" ]]; then
  echo "error: cloudflared not found (install via Homebrew or set CLOUDFLARED=)" >&2
  exit 1
fi
if [[ ! -f "${TOKEN_FILE}" ]]; then
  echo "error: missing ${TOKEN_FILE} — Builder must install connect-local-aviz token first" >&2
  exit 1
fi

mkdir -p "${LOG_DIR}" "${AGENT_DIR}"
cat >"${AGENT_DIR}/${LABEL}.plist" <<EOF
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>Label</key>
  <string>${LABEL}</string>
  <key>ProgramArguments</key>
  <array>
    <string>${CLOUDFLARED}</string>
    <string>tunnel</string>
    <string>run</string>
    <string>--protocol</string>
    <string>http2</string>
    <string>--token-file</string>
    <string>${TOKEN_FILE}</string>
  </array>
  <key>RunAtLoad</key>
  <true/>
  <key>KeepAlive</key>
  <true/>
  <key>StandardOutPath</key>
  <string>${LOG_DIR}/connector.log</string>
  <key>StandardErrorPath</key>
  <string>${LOG_DIR}/connector.err.log</string>
</dict>
</plist>
EOF

launchctl bootout "gui/$(id -u)/${LABEL}" 2>/dev/null || true
launchctl bootstrap "gui/$(id -u)" "${AGENT_DIR}/${LABEL}.plist"
sleep 3
if pgrep -fl "cloudflared tunnel run" | grep -q "agent-app-tunnel.token"; then
  echo "connector launchd active (${LABEL})"
else
  echo "warning: connector process not visible yet — check ${LOG_DIR}/connector.err.log" >&2
fi
