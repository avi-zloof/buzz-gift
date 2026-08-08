# Eitan Medical Buzz — fork strategy

**Product branch:** `eitan/medical` ← **you are on this branch for all Eitan work**  
**Upstream mirror:** `main` (tracks `block/buzz`)  
**Fork:** https://github.com/avi-zloof/buzz  
**Upstream:** https://github.com/block/buzz  
**Local path:** `~/Documents/github/Eitan-Buzz`

This checkout is the **source of truth** for a branded / customized Buzz (desktop + mobile + relay).  
It is separate from the live relay runtime under `~/Documents/github/buzz` (Docker/`target` deploy tree).

---

## Goals

1. Stop depending long-term on Block’s stock `.dmg` / App Store builds.
2. Build desktop, mobile, and relay from this repo with Eitan Medical adjustments (branding, UI, small fixes, default relay).
3. Periodically absorb upstream Buzz without drowning in conflicts.
4. Keep our permanent diff **small and documented**.

---

## Remotes

| Remote     | URL                                      | Role                                      |
|------------|------------------------------------------|-------------------------------------------|
| `origin`   | `https://github.com/avi-zloof/buzz.git`  | Our fork — push product work here         |
| `upstream` | `https://github.com/block/buzz.git`      | Block’s repo — fetch only (never push)    |

```bash
git remote -v
# origin    → avi-zloof/buzz
# upstream  → block/buzz
```

---

## Branches

| Branch           | Purpose |
|------------------|---------|
| `main`           | Clean mirror of `upstream/main`. No Eitan product commits. |
| `eitan/medical`  | **Long-lived product branch.** All branding, UI, defaults, and local fixes. |
| `sync/YYYY-MM-DD` (optional) | Scratch branch for a large upstream merge; merge into `eitan/medical` when green. |

**Rule:** Never commit product changes on `main`. Always work on `eitan/medical` (or a short-lived feature branch off it).

Confirm you are on the product branch:

```bash
git -C ~/Documents/github/Eitan-Buzz rev-parse --abbrev-ref HEAD
# expect: eitan/medical
```

---

## Sync cadence (pull latest Buzz into our fork)

Do this weekly / when a release you care about lands:

```bash
cd ~/Documents/github/Eitan-Buzz

# 1) Refresh the clean mirror
git checkout main
git fetch upstream
git merge --ff-only upstream/main   # or: git reset --hard upstream/main
git push origin main

# 2) Bring upstream into the product branch
git checkout eitan/medical
git merge main
# resolve conflicts → run checks → smoke test

git push origin eitan/medical
```

Prefer **merge** (not rebase) on `eitan/medical` so production history stays stable.

After each sync:

1. Read upstream migration / release notes if any.
2. Run project checks (`just check` / focused desktop + relay tests as available).
3. Smoke: relay health, invite join, one channel message, one agent mention.
4. Tag a product build when you ship: `eitan-YYYY.MM.DD` (or `medical-<upstream>+eitan.N`).

---

## What belongs in `eitan/medical`

**Keep the patch set thin:**

| Do | Avoid |
|----|--------|
| App name, icons, colors, medical copy | Rewriting NIP-43 / invite / membership core |
| Default relay → `wss://buzz.aviz.co.il` | Huge unrelated refactors |
| Small UI polish and local bugfixes | Permanent copies of upstream WIP |
| Fixes we intend to upstream as PRs | Deep agent-runtime forks without need |

If a fix is generally useful, open a PR to `block/buzz` and drop it from this branch once merged upstream.

Maintain a short list of intentional divergences in this file (below) as they accumulate.

### Intentional divergences (update when you change product code)

_None yet — branch created from upstream `main` at bootstrap. Add bullets here as commits land._

---

## Three artifacts, one branch

Same git branch builds three shippables on different cadences:

1. **Relay** — what runs behind `buzz.aviz.co.il` (later: intranet-only).
2. **Desktop** — our signed app (not Block’s DMG).
3. **Mobile** — our bundle id + Apple Developer / TestFlight.

Upstream tags (`desktop-v0.5.7`) document Block’s cuts. **Our** tags document “upstream commit X + eitan patches.”

---

## Relation to the live relay today

| Path | What it is |
|------|------------|
| `~/Documents/github/Eitan-Buzz` | Full source fork (this repo) |
| `~/Documents/github/buzz` | Existing relay deploy artifacts (`docker-compose`, `target`, `web`) — do not confuse with the fork |

Long-term: build and deploy the relay **from `eitan/medical`** so clients and server stay aligned. Until then, treat the deploy tree as runtime-only.

---

## Day-to-day

```bash
cd ~/Documents/github/Eitan-Buzz
git checkout eitan/medical
# … edit …
git add -A
git commit -m "brand: … / fix: … / chore: …"
git push origin eitan/medical
```

One concern per commit. Before a sync, note the running relay’s commit; after sync, migrate if needed and smoke-test.

---

## License

Upstream is Apache-2.0. Keep notices; branding a fork for Eitan Medical use is fine.
