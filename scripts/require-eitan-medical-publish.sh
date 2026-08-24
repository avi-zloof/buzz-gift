#!/usr/bin/env bash
# Refuse live Eitan updater publishes that are not built from origin/eitan/medical
# after all prior ships have landed.
#
# Every Eitan publish MUST be built from origin/eitan/medical AFTER the new PR
# is merged into medical. Never publish from cursor/sso-first-run or any feature
# branch that is not medical+all prior ships. 0.7.11 missed Keychain-removal
# because #68 was not merged yet — that is sequencing, not a lost feature. After
# #68 is on medical, 0.7.12 from that tip has BOTH (tunnels/NIP-98 and file-only
# identity). Override only with EITAN_PUBLISH_ALLOW_DIVERGED=1 (loud warning).
set -euo pipefail

ROOT="${EITAN_PUBLISH_GUARD_ROOT:-}"
if [[ -z "$ROOT" ]]; then
  ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
fi

refresh_origin_medical() {
  if ! git -C "$ROOT" rev-parse --is-inside-work-tree >/dev/null 2>&1; then
    echo "error: not a git work tree: $ROOT" >&2
    return 1
  fi
  if git -C "$ROOT" remote get-url origin >/dev/null 2>&1; then
    if ! git -C "$ROOT" fetch --quiet origin eitan/medical; then
      echo "warning: git fetch origin eitan/medical failed; using existing origin/eitan/medical" >&2
    fi
  fi
  if ! git -C "$ROOT" rev-parse --verify -q origin/eitan/medical >/dev/null; then
    echo "error: origin/eitan/medical is missing; fetch it before publishing" >&2
    return 1
  fi
}

medical_tip_ok() {
  local branch descendant missing
  branch="$(git -C "$ROOT" rev-parse --abbrev-ref HEAD)"
  descendant=0
  if git -C "$ROOT" merge-base --is-ancestor origin/eitan/medical HEAD; then
    descendant=1
  fi
  missing="$(git -C "$ROOT" rev-list --count origin/eitan/medical ^HEAD)"
  # (a) on eitan/medical OR HEAD is a descendant of origin/eitan/medical
  # (b) not missing the medical tip (rev-list origin/eitan/medical ^HEAD is empty)
  if { [[ "$branch" == "eitan/medical" ]] || [[ "$descendant" -eq 1 ]]; } && [[ "$missing" -eq 0 ]]; then
    return 0
  fi
  return 1
}

print_divergence() {
  local branch head medical
  branch="$(git -C "$ROOT" rev-parse --abbrev-ref HEAD)"
  head="$(git -C "$ROOT" rev-parse --short HEAD)"
  medical="$(git -C "$ROOT" rev-parse --short origin/eitan/medical)"
  echo "  branch: $branch" >&2
  echo "  HEAD: $head" >&2
  echo "  origin/eitan/medical: $medical" >&2
  echo "  commits on medical missing from HEAD:" >&2
  git -C "$ROOT" rev-list --oneline origin/eitan/medical ^HEAD >&2 || true
}

require_eitan_medical_publish() {
  refresh_origin_medical
  if medical_tip_ok; then
    echo "==> Publish guard: HEAD contains origin/eitan/medical"
    return 0
  fi
  if [[ "${EITAN_PUBLISH_ALLOW_DIVERGED:-}" == "1" ]]; then
    echo "!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!" >&2
    echo "WARNING: EITAN_PUBLISH_ALLOW_DIVERGED=1 — publishing a tree that is" >&2
    echo "NOT origin/eitan/medical + all prior ships. This is how 0.7.11 shipped" >&2
    echo "tunnels without Keychain-removal (#68). You will regress any ship that" >&2
    echo "landed on medical but is missing from this branch." >&2
    print_divergence
    echo "!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!" >&2
    return 0
  fi
  echo "error: refuse EITAN publish: HEAD is not origin/eitan/medical + all prior ships" >&2
  echo "       Publish only after merging the feature into eitan/medical, then build" >&2
  echo "       from that tip (never from cursor/sso-first-run or a stale feature branch)." >&2
  print_divergence
  echo "       Local rebuilds: EITAN_PUBLISH_UPDATES=0" >&2
  echo "       Emergency override: EITAN_PUBLISH_ALLOW_DIVERGED=1" >&2
  return 1
}

self_test() {
  local tmp
  tmp="$(mktemp -d "${TMPDIR:-/tmp}/eitan-publish-guard.XXXXXX")"
  trap 'rm -rf "$tmp"' RETURN
  git init -q -b eitan/medical "$tmp"
  git -C "$tmp" config user.email "guard@example.test"
  git -C "$tmp" config user.name "Guard Test"
  echo one >"$tmp/a"
  git -C "$tmp" add a
  git -C "$tmp" commit -q -m "medical base"
  git -C "$tmp" update-ref refs/remotes/origin/eitan/medical HEAD
  echo two >"$tmp/b"
  git -C "$tmp" add b
  git -C "$tmp" commit -q -m "medical tip"
  git -C "$tmp" update-ref refs/remotes/origin/eitan/medical HEAD

  EITAN_PUBLISH_GUARD_ROOT="$tmp"
  ROOT="$tmp"
  medical_tip_ok || {
    echo "self-test: eitan/medical at tip should pass" >&2
    return 1
  }

  git -C "$tmp" checkout -q -b cursor/stale-feature HEAD~1
  if medical_tip_ok; then
    echo "self-test: stale feature missing medical tip should fail" >&2
    return 1
  fi

  EITAN_PUBLISH_ALLOW_DIVERGED=1
  # override is enforced by require_eitan_medical_publish, not medical_tip_ok
  unset EITAN_PUBLISH_ALLOW_DIVERGED

  git -C "$tmp" checkout -q -b cursor/on-tip
  git -C "$tmp" merge -q --ff-only eitan/medical
  medical_tip_ok || {
    echo "self-test: descendant of medical tip should pass" >&2
    return 1
  }

  echo "self-test: ok"
}

if [[ "${1:-}" == "--self-test" ]]; then
  self_test
  exit 0
fi

require_eitan_medical_publish
