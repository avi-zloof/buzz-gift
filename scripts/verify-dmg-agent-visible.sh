#!/usr/bin/env bash
# Fail-closed proof that a managed agent is visible on THIS Mac's installed DMG.
#
# Agents must not tell the user a create/fix worked unless this script exits 0.
# A row in managed-agents.json is not enough. Playwright mock-bridge screenshots
# are not enough. Atlas disk is not enough.
#
# Exit codes:
#   0  visible — store instance + live Eitan-Buzz window proof of the name
#   1  usage / self-test failure
#   2  not visible — do not claim success (store-only, no window, Atlas host, …)
set -euo pipefail

usage() {
  cat <<'EOF'
Usage:
  ./scripts/verify-dmg-agent-visible.sh --name "AI Infra Pitch"
  ./scripts/verify-dmg-agent-visible.sh --self-test

Options:
  --name TEXT          Display name or slug to prove (required unless --self-test)
  --store-path PATH    Override managed-agents.json (tests only)
  --app PATH           Override installed app (default: ~/Applications/Eitan-Buzz.app)
  --bundle-id ID       Default: il.co.eitanmedical.buzz
  --skip-window        Still exits 2. Never becomes a pass. Debug only.
  --self-test          Run matcher fixtures; no live app required
EOF
}

NAME=""
STORE_PATH=""
APP_PATH="${HOME}/Applications/Eitan-Buzz.app"
BUNDLE_ID="il.co.eitanmedical.buzz"
SKIP_WINDOW=0
SELF_TEST=0

while [[ $# -gt 0 ]]; do
  case "$1" in
    --name) NAME="${2:-}"; shift 2 ;;
    --store-path) STORE_PATH="${2:-}"; shift 2 ;;
    --app) APP_PATH="${2:-}"; shift 2 ;;
    --bundle-id) BUNDLE_ID="${2:-}"; shift 2 ;;
    --skip-window) SKIP_WINDOW=1; shift ;;
    --self-test) SELF_TEST=1; shift ;;
    -h|--help) usage; exit 0 ;;
    *) echo "unknown argument: $1" >&2; usage >&2; exit 1 ;;
  esac
done

support_dir="${HOME}/Library/Application Support/${BUNDLE_ID}"
default_store="${support_dir}/agents/managed-agents.json"
STORE_PATH="${STORE_PATH:-$default_store}"
PROOF_DIR="${support_dir}/agents/dmg-verify-proofs"
mkdir -p "${PROOF_DIR}" 2>/dev/null || true

emit_fail() {
  local reason="$1"
  python3 -c '
import json, datetime, os, sys
print(json.dumps({
    "result": "not_visible",
    "reason": sys.argv[1],
    "name": os.environ.get("VERIFY_NAME", ""),
    "host": os.environ.get("VERIFY_HOST", ""),
    "store_path": os.environ.get("VERIFY_STORE", ""),
    "message": "Do not tell the user this agent is fixed or visible.",
    "checked_at": datetime.datetime.now(datetime.timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"),
}, indent=2))
' "$reason"
  echo "VERIFY FAIL: ${reason}" >&2
  echo "Do not tell the user this agent is fixed or visible." >&2
  exit 2
}

export VERIFY_NAME="$NAME"
export VERIFY_HOST="$(hostname)"
export VERIFY_STORE="$STORE_PATH"

# --- store matcher (used by live run and --self-test) -------------------------
match_store() {
  python3 - "$1" "$2" <<'PY'
import json, sys

path, needle = sys.argv[1], sys.argv[2]
needle_l = needle.strip().casefold()
if not needle_l:
    print(json.dumps({"ok": False, "error": "empty name"}))
    sys.exit(0)

try:
    data = json.load(open(path))
except Exception as exc:
    print(json.dumps({"ok": False, "error": f"store unreadable: {exc}"}))
    sys.exit(0)

if not isinstance(data, list):
    print(json.dumps({"ok": False, "error": "store is not a list"}))
    sys.exit(0)

def labels(rec):
    out = []
    for key in ("display_name", "name", "slug"):
        val = rec.get(key)
        if isinstance(val, str) and val.strip():
            out.append(val)
    return out

def matches(rec):
    return any(val.strip().casefold() == needle_l for val in labels(rec))

definitions = [r for r in data if isinstance(r, dict) and matches(r) and not str(r.get("pubkey") or "").strip()]
instances = [r for r in data if isinstance(r, dict) and matches(r) and str(r.get("pubkey") or "").strip()]

print(json.dumps({
    "ok": bool(instances),
    "definition_count": len(definitions),
    "instance_count": len(instances),
    "instance_pubkeys": [r.get("pubkey") for r in instances],
    "display_names": list({
        (r.get("display_name") or r.get("name") or "")
        for r in definitions + instances
        if (r.get("display_name") or r.get("name"))
    }),
    "runtime_pids": [r.get("runtime_pid") for r in instances],
}))
PY
}

if [[ "$SELF_TEST" -eq 1 ]]; then
  tmp="$(mktemp -d)"
  trap 'rm -rf "$tmp"' EXIT
  cat >"${tmp}/store.json" <<'JSON'
[
  {"pubkey": "", "name": "ai-infra-pitch", "display_name": "AI Infra Pitch", "slug": "c650b3ff"},
  {"pubkey": "aabbccddeeff00112233445566778899aabbccddeeff00112233445566778899", "name": "ai-infra-pitch", "display_name": "AI Infra Pitch", "persona_id": "c650b3ff"},
  {"pubkey": "1111", "name": "Other", "display_name": "Other Agent"}
]
JSON
  got="$(match_store "${tmp}/store.json" "AI Infra Pitch")"
  python3 -c '
import json, sys
got = json.loads(sys.argv[1])
assert got["ok"] is True, got
assert got["instance_count"] == 1, got
assert got["definition_count"] == 1, got
' "$got"
  got="$(match_store "${tmp}/store.json" "missing-agent")"
  python3 -c '
import json, sys
got = json.loads(sys.argv[1])
assert got["ok"] is False, got
assert got["instance_count"] == 0, got
' "$got"
  echo '{"result":"self_test_ok"}'
  exit 0
fi

if [[ -z "$NAME" ]]; then
  usage >&2
  exit 1
fi

# Atlas (and any other remote builder host) cannot prove Avi's DMG.
host="$(hostname | tr '[:upper:]' '[:lower:]')"
if [[ "$host" == *atlas* ]]; then
  emit_fail "this host looks like Atlas ($(hostname)); Avi's DMG is not here"
fi

if [[ ! -d "$APP_PATH" ]]; then
  emit_fail "installed app missing at ${APP_PATH}"
fi

if [[ ! -f "$STORE_PATH" ]]; then
  emit_fail "agent store missing at ${STORE_PATH}"
fi

match_json="$(match_store "$STORE_PATH" "$NAME")"
if ! python3 -c 'import json,sys; sys.exit(0 if json.loads(sys.argv[1]).get("ok") else 1)' "$match_json"; then
  emit_fail "no keyed instance named '${NAME}' in ${STORE_PATH}"
fi

# Must be the installed product binary, not a cargo/dev build.
app_exe="${APP_PATH}/Contents/MacOS/buzz-desktop"
if [[ ! -x "$app_exe" ]]; then
  emit_fail "installed binary missing at ${app_exe}"
fi

if ! pgrep -f "$app_exe" >/dev/null 2>&1; then
  emit_fail "installed Eitan-Buzz is not running (${app_exe})"
fi

if [[ "$SKIP_WINDOW" -eq 1 ]]; then
  emit_fail "store has '${NAME}' but --skip-window was set; UI is unproven"
fi

# Ask the running app to show the Agents library (no-op on builds that
# do not yet handle buzz://agents). Then capture the real window.
open "buzz://agents" >/dev/null 2>&1 || true
sleep 1

stamp="$(date -u +%Y%m%dT%H%M%SZ)"
safe_name="$(printf '%s' "$NAME" | tr -cs 'A-Za-z0-9._-' '-' | sed 's/^-//;s/-$//')"
shot="${PROOF_DIR}/${stamp}-${safe_name}.png"
ax_file="${PROOF_DIR}/${stamp}-${safe_name}.ax.txt"
ocr_file="${PROOF_DIR}/${stamp}-${safe_name}.ocr.txt"

python3 - "$shot" <<'PY' || true
import sys
path = sys.argv[1]
try:
    import Quartz
except ImportError:
    sys.exit(0)

options = (
    Quartz.kCGWindowListOptionOnScreenOnly
    | Quartz.kCGWindowListExcludeDesktopElements
)
windows = Quartz.CGWindowListCopyWindowInfo(options, Quartz.kCGNullWindowID) or []
chosen = None
for window in windows:
    owner = (window.get("kCGWindowOwnerName") or "")
    owner_l = owner.casefold()
    if "buzz-desktop" in owner_l or owner_l in {"eitan-buzz", "eitan buzz", "buzz"}:
        bounds = window.get("kCGWindowBounds") or {}
        w = float(bounds.get("Width") or 0)
        h = float(bounds.get("Height") or 0)
        if w >= 400 and h >= 300:
            chosen = window
            break
if chosen is None:
    sys.exit(0)

wid = int(chosen["kCGWindowNumber"])
image = Quartz.CGWindowListCreateImage(
    Quartz.CGRectNull,
    Quartz.kCGWindowListOptionIncludingWindow,
    wid,
    Quartz.kCGWindowImageBoundsIgnoreFraming,
)
if image is None:
    sys.exit(0)

from Quartz import CGImageDestinationCreateWithURL, CGImageDestinationAddImage, CGImageDestinationFinalize
from Foundation import NSURL
url = NSURL.fileURLWithPath_(path)
dest = CGImageDestinationCreateWithURL(url, "public.png", 1, None)
if dest is None:
    sys.exit(0)
CGImageDestinationAddImage(dest, image, None)
CGImageDestinationFinalize(dest)
print(path)
PY

# Accessibility dump — often empty for WKWebView; still try.
osascript <<'APPLESCRIPT' >"$ax_file" 2>/dev/null || true
tell application "System Events"
  if not (exists process "buzz-desktop") then return "NO_PROCESS"
  tell process "buzz-desktop"
    set frontmost to true
    delay 0.2
    try
      click button "Agents" of group 1 of group 1 of window 1
    end try
    try
      set names to {}
      repeat with el in entire contents of window 1
        try
          set n to name of el
          if n is not missing value then copy n to end of names
        end try
      end repeat
      return names as string
    on error errMsg
      return "AX_ERROR:" & errMsg
    end try
  end tell
end tell
APPLESCRIPT

if command -v tesseract >/dev/null 2>&1 && [[ -f "$shot" ]]; then
  tesseract "$shot" stdout -l eng 2>/dev/null >"$ocr_file" || true
fi

export VERIFY_SHOT="$shot"
export VERIFY_AX="$ax_file"
export VERIFY_OCR="$ocr_file"
export VERIFY_MATCH="$match_json"

python3 - <<'PY'
import json, os, sys, datetime, pathlib

name = os.environ["VERIFY_NAME"].strip()
needles = {name.casefold()}
# also accept slug-ish variants from the store match
try:
    match = json.loads(os.environ.get("VERIFY_MATCH") or "{}")
    for display in match.get("display_names") or []:
        if display:
            needles.add(display.casefold())
except Exception:
    pass

def hay(path):
    try:
        return pathlib.Path(path).read_text(errors="ignore")
    except Exception:
        return ""

ax = hay(os.environ.get("VERIFY_AX", ""))
ocr = hay(os.environ.get("VERIFY_OCR", ""))
shot = os.environ.get("VERIFY_SHOT", "")
shot_ok = bool(shot and pathlib.Path(shot).is_file() and pathlib.Path(shot).stat().st_size > 2000)
blob = f"{ax}\n{ocr}"
found = any(n and n in blob.casefold() for n in needles)

payload = {
    "result": "visible" if found else "not_visible",
    "name": name,
    "host": os.environ.get("VERIFY_HOST"),
    "store": json.loads(os.environ.get("VERIFY_MATCH") or "{}"),
    "screenshot": shot if shot_ok else None,
    "ax_chars": len(ax.strip()),
    "ocr_chars": len(ocr.strip()),
    "ui_name_found": found,
    "message": (
        "Live DMG window contains the agent name."
        if found
        else "Do not tell the user this agent is fixed or visible."
    ),
    "checked_at": datetime.datetime.now(datetime.timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"),
}
print(json.dumps(payload, indent=2))
proof = pathlib.Path(os.environ.get("VERIFY_SHOT") or ".")
if proof.parent.is_dir():
    (proof.parent / (proof.stem + ".json")).write_text(json.dumps(payload, indent=2) + "\n")
sys.exit(0 if found else 2)
PY
status=$?
if [[ "$status" -ne 0 ]]; then
  echo "VERIFY FAIL: store has '${NAME}' but the live Eitan-Buzz window did not prove the name." >&2
  echo "Screenshot (if any): ${shot}" >&2
  echo "Do not tell the user this agent is fixed or visible." >&2
  exit 2
fi
echo "VERIFY PASS: live DMG window contains '${NAME}'" >&2
exit 0
