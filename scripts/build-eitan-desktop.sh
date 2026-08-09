#!/usr/bin/env bash
# Build an unsigned Eitan Medical macOS desktop DMG.
#
# Usage:
#   ./scripts/build-eitan-desktop.sh
#
# Environment:
#   EITAN_MESH_LLM=1   include mesh-llm (Share Compute; much slower build)
#
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$ROOT"

if [[ -f "$ROOT/bin/activate-hermit" ]]; then
  # shellcheck disable=SC1091
  . "$ROOT/bin/activate-hermit"
fi

export BUZZ_RELAY_URL="${BUZZ_RELAY_URL:-wss://buzz.aviz.co.il}"
export BUZZ_BUILD_AUTO_CONNECT_DEFAULT_RELAY=1

echo "==> Eitan desktop build"
echo "    relay: $BUZZ_RELAY_URL"
echo "    auto-connect default relay: yes"

echo "==> Building sidecars (release)"
cargo build --release \
  -p buzz-acp \
  -p buzz-agent \
  -p buzz-backend-kubernetes \
  -p buzz-dev-mcp \
  -p git-credential-nostr \
  -p buzz-cli

echo "==> Bundling sidecars"
./scripts/bundle-sidecars.sh

FEATURES=()
if [[ "${EITAN_MESH_LLM:-0}" == "1" ]]; then
  echo "==> mesh-llm enabled (EITAN_MESH_LLM=1)"
  FEATURES+=(--features mesh-llm)
else
  echo "==> mesh-llm skipped (chat client only; set EITAN_MESH_LLM=1 to include Share Compute)"
fi

echo "==> Building desktop DMG (unsigned)"
(
  cd desktop
  if ((${#FEATURES[@]})); then
    pnpm tauri build --verbose --no-sign "${FEATURES[@]}"
  else
    pnpm tauri build --verbose --no-sign
  fi
)

BUNDLE_DIR="$ROOT/desktop/src-tauri/target/release/bundle"
DMG="$(find "$BUNDLE_DIR/dmg" -name '*.dmg' -type f 2>/dev/null | head -1 || true)"
if [[ -z "$DMG" ]]; then
  echo "error: no DMG found under $BUNDLE_DIR/dmg" >&2
  exit 1
fi

echo ""
echo "==> DMG ready: $DMG"
echo "    Install: open the DMG, drag Eitan Buzz to Applications."
echo "    Gatekeeper: unsigned build — Right-click the app → Open on first launch."
