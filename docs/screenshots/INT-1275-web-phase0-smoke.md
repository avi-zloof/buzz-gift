# INT-1275 — Web client Phase 0 smoke test

Phase 0 reuses `desktop/src` as a browser SPA (`pnpm build:web`) with a
browser keystore (PBKDF2 + AES-GCM in IndexedDB) and relay-side static serve.

## Local preview (Vite only)

```bash
. ./bin/activate-hermit
cd desktop
pnpm install
pnpm build:web
pnpm exec vite preview --mode web --base /app/ --port 4173 --host 127.0.0.1 --strictPort
```

Open `http://127.0.0.1:4173/app/` — hash routes look like `/app/#/…`.

Default relay target is `wss://buzz2.aviz.co.il` via `desktop/.env.web`
(`VITE_DEFAULT_RELAY_URL`). Override:

```bash
VITE_DEFAULT_RELAY_URL=ws://localhost:3000 pnpm dev:web
```

## Relay-integrated serve

```bash
. ./bin/activate-hermit
just relay-desktop-web
```

Env vars:

| Variable | Purpose |
|----------|---------|
| `BUZZ_WEB_DIR=./desktop/dist` | Directory produced by `pnpm build:web` |
| `BUZZ_WEB_SPA=full` | SPA fallback for `/app/` client routes + assets |
| `BUZZ_REQUIRE_AUTH_TOKEN=true` | REST bridge requires NIP-98 (production default) |
| `BUZZ_CORS_ORIGINS` | Comma-separated browser origins (if SPA host ≠ relay host) |
| `VITE_DEFAULT_RELAY_URL` | Build-time default relay for the web bundle |

Deploying onto `buzz2.aviz.co.il`:

```bash
BUZZ_WEB_DIR=/path/to/desktop/dist \
BUZZ_WEB_SPA=full \
BUZZ_REQUIRE_AUTH_TOKEN=true \
BUZZ_CORS_ORIGINS=https://buzz2.aviz.co.il \
RELAY_URL=wss://buzz2.aviz.co.il \
cargo run -p buzz-relay
```

Browse `https://buzz2.aviz.co.il/app/`.

## Expected Phase 0 boot

1. Machine onboarding gate renders (no Tauri hang).
2. Create identity → set backup password → encrypted key in IndexedDB.
3. Add/join a community pointing at the relay.
4. Relay WebSocket connects in-browser; NIP-42 AUTH succeeds (no fatal console errors).

Reload: unlock screen asks for backup password (`browser-keystore` locked state).

## Known gaps (Phase 1+ / INT-1276)

- Full channel/message parity, agents UI, huddles, NIP-07 extension.
- Most Tauri `invoke` paths still native-only (graceful failure / noop).
- Media upload/proxy and managed agents require desktop backend.

## Evidence

See PR body console log excerpt from local `pnpm build:web` + Chrome boot.
