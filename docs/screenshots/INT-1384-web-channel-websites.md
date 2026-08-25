# INT-1384 — Web client channel website tabs

Browser SPA (`desktop` Vite `--mode web`) reads/writes kind:40150 via NIP-98 HTTP
bridge (`webGetChannelWebsites` / `webSetChannelWebsites` in `webRelayBridge.ts`).

## Local preview + smoke

```bash
. ./bin/activate-hermit
cd desktop
pnpm exec playwright test -c playwright.web-smoke.config.ts tests/e2e/web-int1384-channel-websites-smoke.spec.ts
```

Live relay: `wss://buzz2.aviz.co.il` (see `desktop/.env.web`). Smoke covers:

- Channel settings → Websites add/remove (kind:40150 publish)
- Header Chat + website tabs
- iframe pane + return to chat

Screenshots: `docs/screenshots/INT-1384-*.png` when the spec runs.

## Atlas preview

```bash
cd desktop && pnpm build:web
pnpm exec vite preview --mode web --base /app/ --port 4173 --host 127.0.0.1 --strictPort
atlas-preview register --project buzz --issue INT-1384 --origin 127.0.0.1:4173
```

Expected host: `buzz-int-1384.atlas.aviz.co.il` (Atlas preview tunnel).
