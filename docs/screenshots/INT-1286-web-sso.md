# INT-1286 — Web SSO on https://buzz2.aviz.co.il

## What changed

| Path | Behavior |
|------|----------|
| `/` (browser `Accept: text/html`) | Web app. No stored identity → `/connect`. After SSO, the chat UI as that person. |
| `/connect` | Work email + **6-digit** Atrium code. Success redirects to `/`. |
| `/app/` | 302 to `/`. |
| `GET /` without HTML (NIP-11 / CLI) | JSON 200. `Accept: application/nostr+json` still JSON. |

`GET /connect` is the SPA shell. `POST /connect/email` and `POST /connect/verify` stay relay-owned.

## Atlas env

| Variable | Required | Notes |
|----------|----------|--------|
| `BUZZ_WEB_SPA=full` | Yes | SPA for `/` and `/connect`. |
| `BUZZ_WEB_DIR` | Yes | `desktop/dist` from `pnpm build:web`, with a real `index.html`. Missing file → HTTP 500. |
| `BUZZ_SSO_PEPPER` | Yes for SSO | HMAC key. Same email → same pubkey. Unset → 503. Do not print it. |
| `BUZZ_ATRIUM_BASE` | No | Relay web SSO proxy URL. Default `https://atrium.deveitaninsights.com`. |
| `ATRIUM_BASE` | No | Deprecated alias for `BUZZ_ATRIUM_BASE` on the relay only. Agents and `atrium-connect` own `ATRIUM_BASE` for their sessions. |

Never put the pepper, an nsec, or a live code in tickets, PR bodies, screenshots, or logs.

`buzz2-chatgpt.aviz.co.il` stays the ChatGPT plugin gateway only.

## Verify

```bash
curl -sS -o /dev/null -w '%{http_code} %{content_type}\n' -H 'Accept: text/html' https://buzz2.aviz.co.il/
curl -sS -o /dev/null -w '%{http_code} %{content_type}\n' https://buzz2.aviz.co.il/connect
curl -sS -o /dev/null -w '%{http_code} %{redirect_url}\n' https://buzz2.aviz.co.il/app/
curl -sS -o /dev/null -w '%{http_code} %{content_type}\n' -H 'Accept: application/nostr+json' https://buzz2.aviz.co.il/
```

1. Open `/` logged out → `/connect`.
2. Email → 6-digit field; sixth digit auto-submits.
3. After a real Atrium code, land on `/` as that user.

## Tests (no live Atrium)

```bash
. ./bin/activate-hermit
cargo test -p buzz-relay --lib router::tests::full_spa_mode_serves_connect_shell_but_not_connect_apis
cargo test -p buzz-relay --lib api::connect
cd desktop && pnpm exec node --import ./test-loader.mjs --experimental-strip-types --test src/features/onboarding/connectSso.test.mjs
```
