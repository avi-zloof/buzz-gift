# INT-1280 — Web client deploy + smoke runbook (Phase 3)

Phase 3 hardens the browser SPA for human dogfood on `buzz2.aviz.co.il` and
documents the relay env required for production-like auth.

## Build + local preview

Always preview the **web-mode** bundle (`--mode web`). Plain `vite preview`
without `--mode web` serves the desktop build and white-screens.

```bash
. ./bin/activate-hermit
cd desktop
pnpm install
pnpm build:web
pnpm exec vite preview --mode web --base /app/ --port 4173 --host 127.0.0.1 --strictPort
```

Open `http://127.0.0.1:4173/app/` (hash routes: `/app/#/…`).

Default relay: `wss://buzz2.aviz.co.il` via `desktop/.env.web`
(`VITE_DEFAULT_RELAY_URL`).

## Playwright suite (phase 0/1/2 + UI screenshots)

`playwright.web-smoke.config.ts` builds and starts the preview server:

```bash
cd desktop
pnpm exec playwright test -c playwright.web-smoke.config.ts
```

| Spec | Covers |
|------|--------|
| `web-phase0-smoke.spec.ts` | Machine onboarding, encrypted backup, buzz2 NIP-42 AUTH, reload unlock |
| `web-phase1-smoke.spec.ts` | Community onboarding, members, send, relay-agent @mention |
| `web-phase2-smoke.spec.ts` | Agents, settings, workflows, edit/reaction/reply/delete/search |
| `web-ui-screenshots.spec.ts` | `docs/screenshots/INT-1280-ui-*.png` |

Smokes hit the **live buzz2 relay** (`wss://buzz2.aviz.co.il`). That deployment
runs with `BUZZ_REQUIRE_AUTH_TOKEN=true`; HTTP bridge calls use **NIP-98**
(`Authorization: Nostr …`), not the dev-only `X-Pubkey` header.

## Relay-integrated serve (dogfood / staging)

From repo root:

```bash
. ./bin/activate-hermit
just relay-desktop-web
```

Or manually:

```bash
. ./bin/activate-hermit
cd desktop && pnpm build:web
BUZZ_WEB_DIR=./desktop/dist \
BUZZ_WEB_SPA=full \
BUZZ_REQUIRE_AUTH_TOKEN=true \
BUZZ_CORS_ORIGINS=https://buzz2.aviz.co.il \
RELAY_URL=wss://buzz2.aviz.co.il \
cargo run -p buzz-relay
```

Browse `https://buzz2.aviz.co.il/app/`.

### Env reference

| Variable | Required | Purpose |
|----------|----------|---------|
| `BUZZ_WEB_DIR` | yes | Path to `desktop/dist` from `pnpm build:web` |
| `BUZZ_WEB_SPA` | yes (`full`) | SPA fallback for `/app/` routes + hashed assets |
| `BUZZ_REQUIRE_AUTH_TOKEN` | yes (`true`) | REST `/query`, `/events`, `/count` require NIP-98; matches production |
| `BUZZ_CORS_ORIGINS` | yes when browser origin ≠ relay host | Comma-separated; include `https://buzz2.aviz.co.il` for same-host SPA |
| `VITE_DEFAULT_RELAY_URL` | build-time | Default relay WS URL baked into the web bundle |

### Security notes (browser keystore)

- Private keys live in **IndexedDB** (`buzz-web-keystore`), encrypted with
  PBKDF2-SHA256 (600k iterations) + AES-GCM. No `nsec` in `localStorage`.
- Unlock password stays in memory only for the session; reload shows lock screen.
- HTTP bridge auth is NIP-98 signed events (kind 27235), not pubkey headers.

## Web feature gates

Preview features listed for `"web"` in `preview-features.json` default **on**
(e.g. workflows via HTTP bridge). Desktop-only surfaces stay hidden via
`isWebClient()` guards:

- Inbox/Home aggregation (nav hidden; stub notice if routed directly)
- Projects / git browser
- Huddles / WebRTC
- Managed-agent spawn / compute settings
- Channel canvas load/edit

## Parity (honest gap auditor)

After Phase 3 harden: **~42%** of full DMG parity (up from ~38% pre-harden).

**Works on web:** machine onboarding, encrypted backup, community join, channels,
DMs, send/edit/react/reply/delete, search, members sidebar, agents directory
(read-only control plane), workflows list, settings (web-safe sections), NIP-42
WS + NIP-98 HTTP, reconnect/stall watchdog.

**Deferred (desktop-only):** inbox aggregation, canvas, huddles, git/projects,
managed-agent harness, media proxy parity, push notifications, full settings.

## Upstream gift prep (block/buzz#2682)

Do **not** open an upstream PR until the checklist passes:

1. Replace `VITE_DEFAULT_RELAY_URL` / buzz2 defaults with neutral `ws://localhost:3000` or env-only.
2. Strip Eitan-specific copy in onboarding/community flows (search `aviz`, `buzz2`, `Eitan`).
3. Move fork seam docs to a short `docs/web-client.md` without internal Jira keys.
4. Confirm `isWebClient()` gates cover all Tauri-only invokes (no silent no-ops that look like success).
5. Run upstream `just ci` + web smoke config against a local relay with `BUZZ_REQUIRE_AUTH_TOKEN=true`.
6. Screenshots: use neutral channel names; no internal relay URLs in PR body.
7. Keep NIP-98 HTTP bridge — upstream relay already supports it when auth token is required.

Existing fork patterns to preserve: `desktop/vite.config.ts` web mode,
`browserKeystore.ts`, `webRelayHttp.ts`, `tauri*.ts` web shims.
