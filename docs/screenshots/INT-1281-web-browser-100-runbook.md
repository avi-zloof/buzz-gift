# INT-1281 — Web browser 100% (browser-possible gaps)

## Run

```bash
cd desktop
pnpm exec playwright test --config playwright.web-smoke.config.ts
```

## Fixed in this PR

| Area | Web behavior |
|------|----------------|
| Starter team PNGs | `publicAssetUrl()` prepends Vite `BASE_URL` (`/app/` on web) |
| Welcome team provisioning | Skipped — no managed-agent kickoff; stage banner never stuck on "Setting up…" |
| Harness onboarding step | Auto-skipped after backup/import — completes machine onboarding |
| Canvas seed | `ensureWelcomeCanvas` no-op on web (no fake success) |
| Clipboard | Already via `navigator.clipboard` in `tauriMedia.ts` |
| Persona @mention spawn | Already skipped in `useMentionSendFlow` |
| Huddles / git / projects / inbox | Already hidden via `isWebClient()` guards |

## Deferred forever (DMG-native)

- Local harness spawn and managed-agent lifecycle
- Huddles and git smart HTTP / terminal substrate
- Channel canvas read/write
- Desktop-only agent provider CLI detection during onboarding

## Screenshots

Committed under `docs/screenshots/INT-1281-*.png` from `web-phase3-smoke.spec.ts`.
