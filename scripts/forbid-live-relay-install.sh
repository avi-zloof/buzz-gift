#!/usr/bin/env bash
# INT-1383: block worktree developers from installing buzz-relay to the live path.
# Usage: forbid-live-relay-install.sh [destination]
#   destination defaults to ~/.local/bin/buzz-relay
# Exits 0 when the install is allowed; exits 1 when cwd is a worktree and
# destination is the live relay binary path.
set -euo pipefail

LIVE_BIN="${HOME}/.local/bin/buzz-relay"
DEST="${1:-$LIVE_BIN}"

# Normalize ~ and relative paths for comparison.
case "$DEST" in
  "~/"*) DEST="${HOME}/${DEST#~/}" ;;
esac
if [[ "$DEST" != /* ]]; then
  DEST="$(cd "$(dirname "$DEST")" 2>/dev/null && pwd)/$(basename "$DEST")"
fi

if [[ "$DEST" != "$LIVE_BIN" ]]; then
  exit 0
fi

in_worktree_cwd() {
  local cwd="$1"
  case "$cwd" in
    *worktree*|*Eitan-Buzz-INT-*|*/.cursor/worktrees/*)
      return 0
      ;;
  esac
  if git -C "$cwd" rev-parse --is-inside-work-tree &>/dev/null; then
    local git_dir
    git_dir="$(git -C "$cwd" rev-parse --git-dir 2>/dev/null || true)"
    case "$git_dir" in
      *worktrees*)
        return 0
        ;;
    esac
  fi
  return 1
}

CWD="$(pwd)"
if in_worktree_cwd "$CWD"; then
  echo "forbid-live-relay-install: refusing to install to live relay path from worktree: $CWD" >&2
  echo "  destination: $DEST (production — wss://buzz2.aviz.co.il)" >&2
  echo "  use scripts/start-isolated-test-relay.sh or Atlas preview (buzz-int-NNNN.atlas.aviz.co.il)" >&2
  exit 1
fi

exit 0
