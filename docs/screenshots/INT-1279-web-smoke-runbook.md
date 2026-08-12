# Web client smoke runbook (INT-1275 / INT-1276 / INT-1279)

Always preview the **web-mode** bundle. Plain `vite preview` (no `--mode web`) serves
the desktop build and white-screens or skips machine onboarding.

```bash
. ./bin/activate-hermit
cd desktop
pnpm install
pnpm build:web
pnpm exec vite preview --mode web --base /app/ --port 4173 --host 127.0.0.1 --strictPort
```

Open `http://127.0.0.1:4173/app/` (hash routes: `/app/#/…`).

## Playwright suite

`playwright.web-smoke.config.ts` builds + starts the preview server automatically:

```bash
cd desktop
pnpm exec playwright test -c playwright.web-smoke.config.ts
```

Specs:

| File | Covers |
|------|--------|
| `web-phase0-smoke.spec.ts` | Machine onboarding, encrypted backup, buzz2 NIP-42 AUTH, reload unlock |
| `web-phase1-smoke.spec.ts` | Community onboarding, members sidebar, send, relay-agent @mention highlight |
| `web-phase2-smoke.spec.ts` | Agents directory, settings, workflows list, edit/reaction/reply/delete/search |
| `web-ui-screenshots.spec.ts` | 1280×720 PNGs under `docs/screenshots/INT-1279-ui-*.png` |

Default relay: `wss://buzz2.aviz.co.il` (`desktop/.env.web` / `VITE_DEFAULT_RELAY_URL`).

## Feature gates on web

Preview features listed for `"web"` in `preview-features.json` default **on** in the
browser bundle (e.g. workflows — HTTP bridge for kind:30620). Desktop-only surfaces
(projects, huddles, managed-agent spawn) stay hidden via `isWebClient()` guards.

## Parity note (honest)

Web Phase 2 smoke exercises ~**48%** of the planned web control-plane checklist and
~**38%** of full DMG parity. Smoke coverage ≠ product parity — canvas, home feed
aggregation, huddles, git/projects, and managed-agent harness remain desktop-only.
