# Eitan Medical Buzz — fork strategy

**Product branch:** `eitan/medical` ← **you are on this branch for all Eitan work**  
**Upstream mirror:** `main` (tracks `block/buzz`)  
**Product remote (Origin):** https://origin.cursor.com/eitanmedical/buzz.git (`eitanmedical/buzz`; CLI: `origin` / `~/.local/bin/origin`)  
**Upstream (OSS):** https://github.com/block/buzz — fetch only; gift-back PRs land here  
**Local path:** `~/Documents/github/Eitan-Buzz` (hub) or an `Eitan-Buzz-INT-*` worktree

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

| Remote     | URL                                                      | Role                                      |
|------------|----------------------------------------------------------|-------------------------------------------|
| `origin`   | `https://origin.cursor.com/eitanmedical/buzz.git`        | Product forge — push branches here          |
| `upstream` | `https://github.com/block/buzz.git`                      | Block OSS — fetch only (never push)       |

```bash
git remote -v
# origin    → eitanmedical/buzz (Origin)
# upstream  → block/buzz (GitHub OSS)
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

## Sync cadence (pull latest Buzz into the product repo)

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
| Default relay → `wss://buzz2.aviz.co.il` | Huge unrelated refactors |
| Small UI polish and local bugfixes | Permanent copies of upstream WIP |
| Fixes we intend to upstream as PRs | Deep agent-runtime forks without need |

If a fix is generally useful, open a PR to `block/buzz` and drop it from this branch once merged upstream.

Maintain a short list of intentional divergences in this file (below) as they accumulate.

### Desktop install channel

Every `./scripts/build-eitan-desktop.sh` **publishes by default** to
`updates.aviz.co.il/assets/desktop-updates/` (`latest.json` + signed
`.app.tar.gz` + `install-eitan-buzz.sh`). Opt out with `EITAN_PUBLISH_UPDATES=0`.

Supported install / upgrade on any Mac (into `~/Applications`, no admin):

```bash
curl -fsSL https://updates.aviz.co.il/assets/desktop-updates/install-eitan-buzz.sh | bash
```

Do **not** drag a DMG to `/Applications`. Local rebuilds use the same build
script with `--bundles app` (no Finder DMG window) and copy into
`~/Applications/Eitan-Buzz.app` **without launching**, so an existing SSO
session is kept — open the app yourself after the build.

### Intentional divergences (update when you change product code)

- **`block/buzz#4994` (ACP agent profile publish / kind:10100)** — cherry-pick or merge until upstream lands on `main`, then drop this bullet after the next `git merge main`.
  - **Symptom:** Setting an agent to “everyone” / “some” (allowlist) does **not** make it reliably `@`-mentionable on other laptops or in newly created channels. Humans appear in `@`; remote agents often do not — even when the agent is already a channel `bot` member.
  - **Root cause (verified on `buzz2.aviz.co.il`):** Desktop mention eligibility reads replaceable kind:**10100** (`respond_to`, `channel_ids`). Nothing in stock Desktop/ACP kept that record in sync. A stale 10100 (e.g. only `#Atrium` in `channel_ids` while the agent was also in `#Buzz`) is treated as an **explicit hide**, which is worse than having no 10100 at all. Manual republish-per-channel is not enterprise-maintainable.
  - **Upstream tracker (watch `main` progress):** [#2508](https://github.com/block/buzz/issues/2508), [#3776](https://github.com/block/buzz/issues/3776), [#3277](https://github.com/block/buzz/issues/3277), [#5363](https://github.com/block/buzz/issues/5363) (post-#4913 residual). Mention-UI-only PRs (e.g. #4137) are **not** sufficient on current `main` if 10100 never auto-updates.
  - **What #4994 changes:** `buzz-acp` publishes full kind:10100 on start and **republishes on membership change**; channel-add policy moves to kind:**10101** (relay + CLI). Requires **relay + agent-host Desktop/ACP** rebuild — not relay restart alone.
  - **Roll-out check:** agent set to anyone → join/create channel → other laptop `@` without hand-publishing 10100. When `upstream/main` contains equivalent commits, remove this bullet after syncing.
- **Desktop branding:** `productName` **Eitan-Buzz**, bundle id `il.co.eitanmedical.buzz` (distinct from Block’s `xyz.block.buzz.app`).
- **Default relay:** build-time `BUZZ_RELAY_URL=wss://buzz2.aviz.co.il` + `BUZZ_BUILD_AUTO_CONNECT_DEFAULT_RELAY=1` via `scripts/build-eitan-desktop.sh`.
- **Identity store:** Eitan desktop builds persist the human nsec in Application Support `identity.key` (`BUZZ_BUILD_IDENTITY_FILE_ONLY=1`). They never read or write the login keychain `buzz-desktop` item, so curl-install does not ask for the Keychain password.
- **Desktop build:** unsigned macOS `.app` + updater `.tar.gz` from `eitan/medical` with Tauri auto-updater (not Block’s GitHub endpoint). Default rebuild does not emit or mount a DMG.
- **Desktop updater:** public manifest at `https://updates.aviz.co.il/assets/desktop-updates/latest.json` (no Cloudflare Access; served from `BUZZ_WEB_DIR/assets/desktop-updates/` on the same tunnel); signing keys live outside the repo at `~/.atrium/eitan-buzz-tauri-updater.key` (mode 600) + `.pub`. Settings shows **Check for Updates** on the About/version row; desktop launch compares `latest.json` and prompts when behind. If the updater plugin is missing, the Check button shows `install-eitan-buzz.sh` — never GitHub releases.
- **Mobile inbox notifications:** local OS banners while the Flutter app is alive (iOS + Android) **and** iOS remote APNs when locked/backgrounded via thin kind:30351 device push endpoints + relay-side APNs (not NIP-PL gateway). Android killed-app FCM is a follow-up. Relay APNs requires env vars in `~/.buzz/relay.env` (`BUZZ_APNS_KEY_PATH`, `BUZZ_APNS_KEY_ID`, optional `BUZZ_APNS_TEAM_ID`, `BUZZ_APNS_TOPIC`, `BUZZ_APNS_PRODUCTION`) — do not commit keys.

---

## Desktop build & download

Build locally (unsigned `.app` + updater artifacts, default relay baked in).
This does **not** produce or mount a Finder DMG:

```bash
cd ~/Documents/github/Eitan-Buzz   # or your INT worktree
git checkout eitan/medical
. ./bin/activate-hermit
./scripts/build-eitan-desktop.sh
```

Output: `desktop/src-tauri/target/release/bundle/macos/Eitan-Buzz.app` plus
`bundle/macos/Eitan.Buzz_<ver>_aarch64.app.tar.gz` and `latest.json` (script prints paths).
Interactive local builds also `ditto` the app to `~/Applications/Eitan-Buzz.app`
without launching it (skip with `EITAN_INSTALL_LOCAL=0`). Rare DMG bundle:
`EITAN_BUNDLE_DMG=1` (that path still mounts Finder).

**Updater keys (one-time):** generate outside the repo; never commit the private key.

```bash
mkdir -p ~/.atrium
(cd desktop && pnpm tauri signer generate -w ~/.atrium/eitan-buzz-tauri-updater.key --ci)
chmod 600 ~/.atrium/eitan-buzz-tauri-updater.key
```

The build script reads `~/.atrium/eitan-buzz-tauri-updater.key` and sets
`BUZZ_UPDATER_PUBLIC_KEY`, `BUZZ_UPDATER_ENDPOINT` (default
`https://updates.aviz.co.il/assets/desktop-updates/latest.json`), and
`TAURI_SIGNING_PRIVATE_KEY_PATH`.

**Publish only from `origin/eitan/medical` after the change is merged to `eitan/medical`.**
`EITAN_PUBLISH_UPDATES=1` (the default) and `publish-eitan-desktop-updates.sh`
refuse to run unless HEAD is `eitan/medical` or a descendant of
`origin/eitan/medical` that is not missing the medical tip (`git merge-base
--is-ancestor origin/eitan/medical HEAD` and `git rev-list origin/eitan/medical
^HEAD` is empty). Never publish from `cursor/sso-first-run` or any feature
branch that is not medical plus all prior ships — that is how 0.7.11 shipped
tunnels without Keychain-removal (#68 was not on medical yet). After #68 is on
medical, 0.7.12 from that tip has both. Local rebuilds on a feature branch:
`EITAN_PUBLISH_UPDATES=0`. Emergency only: `EITAN_PUBLISH_ALLOW_DIVERGED=1`.

**Publish updater artifacts** to the live relay web tree (served from `BUZZ_WEB_DIR` in
`~/.buzz/relay.env` — no GitHub token in the app; private release assets are for humans only):

```bash
EITAN_PUBLISH_UPDATES=1 ./scripts/build-eitan-desktop.sh
# or after a build:
EITAN_UPDATER_ARCHIVE=... EITAN_UPDATER_LATEST_JSON=... ./scripts/publish-eitan-desktop-updates.sh
curl -fsS https://updates.aviz.co.il/assets/desktop-updates/latest.json
```

**Share Compute:** mesh-llm is off by default (faster build). For Share Compute support:

```bash
EITAN_MESH_LLM=1 ./scripts/build-eitan-desktop.sh
```

**Install (unsigned):** use the curl installer above into `~/Applications`. On first launch macOS Gatekeeper may block unsigned apps — **Right-click → Open** (or System Settings → Privacy & Security → Open Anyway). Installed builds auto-update from `updates.aviz.co.il`.

**Product tags:** tag shipped builds on `origin/eitan/medical` (`eitan-YYYY.MM.DD` or `eitan-YYYY.MM.DD.N`). First install is `install-eitan-buzz.sh`; the updater fetches signed archives from the relay host above (not GitHub).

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
| `~/Documents/github/Eitan-Buzz` | Full product source (this repo; hub or INT worktree) |
| `~/Documents/github/buzz` | Existing relay deploy artifacts (`docker-compose`, `target`, `web`) — do not confuse with the product repo |

Long-term: build and deploy the relay **from `eitan/medical`** so clients and server stay aligned. Until then, treat the deploy tree as runtime-only.

### Runtime model (keep Docker; rebuild binary)

**Docker is infra only** (Postgres `:55432`, Redis, MinIO) — leave it running across app updates.  
**Relay** is a native binary (`cargo build -p buzz-relay`) via LaunchAgent + `~/.buzz/relay.env` on `:3100`.  
**Tunnel** `buzz.aviz.co.il` → `:3100` stays as-is.

On code change from this branch: rebuild relay (+ `web/dist` if needed) → point `BUZZ_RELAY_BIN` / `BUZZ_WEB_DIR` at this tree → restart relay. **Do not rebuild Docker for normal Buzz source changes.** Keep relay keys and `RELAY_URL=wss://buzz.aviz.co.il`. Run new migrations against the live DB before swapping a newer binary.

Also stored for agents in Confluence: [proven learnings](https://eitanmedical.atlassian.net/wiki/spaces/Atrium/pages/2583265291/eitan-buzz-proven-learnings) + [playbook](https://eitanmedical.atlassian.net/wiki/spaces/Atrium/pages/2583232523/eitan-buzz-execution-playbook).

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
