# INT-1286 — Web SSO (`/connect`) vs classic `/app`

## What changed

| Path | Behavior |
|------|----------|
| `/app` (Vite base `/app/`, hash router) | Classic onboarding: generate nsec, next/next. `MachineOnboardingFlow` happy path is unchanged. |
| `/connect` | Email + 4-digit Atrium code (same contract as the ChatGPT gateway). Success imports the derived identity into the same-origin browser keystore and redirects to `/app/`. |

`GET /connect` is still the SPA shell. `POST /connect/email` and `POST /connect/verify` are relay-owned and must not fall through to the SPA.

## Atlas env

| Variable | Required | Notes |
|----------|----------|--------|
| `BUZZ_SSO_PEPPER` | Yes for SSO | HMAC key. Same email always derives the same pubkey. Unset → both endpoints return 503 `SSO is not configured`. Do not invent a default. |
| `ATRIUM_BASE` | No | Default `https://atrium.deveitaninsights.com`. Relay proxies `teams-authorize` / `teams-authorize-verify` with no system proxy. |

Never put the pepper, an nsec, or a live code in tickets, PR bodies, screenshots, or logs.

## Verify locally

1. Relay with `BUZZ_WEB_SPA=full`, `BUZZ_WEB_DIR` pointing at `desktop/dist` (`pnpm build:web`), plus the two env vars above.
2. `GET /app` → classic generate-nsec onboarding.
3. `GET /connect` → work-email form (not the same flow as `/app`).
4. Submit a work email → 4-digit field appears; fourth digit auto-submits.
5. After a real Atrium code, the browser lands on `/app/` as that user (reuse on the same email).
6. `GET /connect/email` without the SPA fallback (POST only; GET should not serve the chat shell as an API).

## Tests (no live Atrium)

```bash
. ./bin/activate-hermit
cargo test -p buzz-relay --lib router::tests::full_spa_mode_serves_connect_shell_but_not_connect_apis
cargo test -p buzz-relay --lib api::connect
cd desktop && pnpm exec node --import ./test-loader.mjs --experimental-strip-types --test src/features/onboarding/connectSso.test.mjs
```
