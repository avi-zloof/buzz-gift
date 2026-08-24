# Atlas agent App tunnel API

**Status:** Approved — implement on Atlas (INT-1370, Aug 2026)  
**Client:** Desktop 0.7.10+ (`desktop/src/features/agents/lib/atlasTunnelClient.ts`, `agent_app_tunnel_api.rs`)  
**Plan of record:** [`docs/architecture/agent-app-tunnel-topology.md`](../architecture/agent-app-tunnel-topology.md)

Atlas holds the Cloudflare account API token. Desktop never receives master credentials — only a **scoped connector token** per owner tunnel.

---

## Authentication (security boundary)

Every endpoint is **POST** with **NIP-98** (`Authorization: Nostr <base64-event>`, kind **27235**).

Atlas MUST:

1. Verify the NIP-98 event signature.
2. Verify `created_at` within ±60s.
3. Verify `u` tag equals the full request URL (including path).
4. Verify `method` tag equals `POST`.
5. Verify `payload` tag equals SHA-256 hex of the raw request body.
6. **Reject unless `event.pubkey` (hex, lowercase) equals `ownerPubkey` in the JSON body.**

Without (6), a caller could provision or register hostnames for another owner's tunnel — hijacking their intranet tab or pointing their hostname at the attacker's machine.

Reference verification (relay pattern): `crates/buzz-relay/src/api/` NIP-98 checks; Desktop signs identically to `desktop/src/shared/api/invites.ts`.

---

## `POST /api/tunnel/provision`

Create or look up the owner's named tunnel; return a connector token.

### Request

```json
{ "ownerPubkey": "<64-hex-nostr-pubkey>" }
```

### Response (200)

```json
{
  "tunnelId": "<uuid>",
  "tunnelName": "buzz-app-owner-70e4fe10",
  "connectorToken": "<write-once; Desktop stores at ~/.buzz/agent-app-tunnel.token>",
  "tokenExpiresAt": null
}
```

### Atlas implementation

1. Normalize `ownerPubkey` → lowercase hex; derive `owner8 = pubkey[0..8]`.
2. Tunnel name: `buzz-app-owner-{owner8}`.
3. Cloudflare API ([create remote tunnel](https://developers.cloudflare.com/cloudflare-one/networks/connectors/cloudflare-tunnel/get-started/create-remote-tunnel-api/)):
   - `POST /accounts/{account_id}/cfd_tunnel` with `config_src: "cloudflare"`, `name: buzz-app-owner-{owner8}`.
   - If tunnel exists, `GET /accounts/{account_id}/cfd_tunnel` filter by name.
4. `GET /accounts/{account_id}/cfd_tunnel/{tunnel_id}/token` → return `connectorToken`.
5. Do **not** log token body. Do **not** persist token in HTML board.

Required CF token permissions: **Cloudflare Tunnel Write**, **DNS Edit** on `aviz.co.il`.

---

## `POST /api/tunnel/register`

Add ingress for one agent App hostname on **that owner's tunnel only**, plus DNS.

### Request

```json
{
  "ownerPubkey": "<64-hex>",
  "hostname": "https://buzz-app-my-agent-70e4fe10.aviz.co.il",
  "localUrl": "http://127.0.0.1:18780/",
  "agentName": "My Agent"
}
```

`hostname` may be sent with or without `https://` — normalize to hostname only for CF/DNS.

### Response (200)

```json
{ "tunnelUrl": "https://buzz-app-my-agent-70e4fe10.aviz.co.il" }
```

### Atlas implementation (must be honest)

1. Auth: NIP-98 + `event.pubkey == ownerPubkey`.
2. Resolve owner tunnel (`buzz-app-owner-{owner8}`); call `/provision` logic if missing.
3. Parse port from `localUrl`; build ingress rule:
   - `hostname` → `http://127.0.0.1:{port}` (trailing slash optional).
4. `PUT /accounts/{account_id}/cfd_tunnel/{tunnel_id}/configurations` — merge hostname into **this tunnel's** ingress only.
5. DNS: CNAME `buzz-app-…` → `{tunnel-id}.cfargotunnel.com` (existing intranet pattern).
6. **Verify before 200:** `GET …/cfd_tunnel/{tunnel_id}/configurations` (or equivalent) and assert the hostname route exists with the expected service URL. If verification fails → **4xx/5xx**, not `{status: registered}`.
7. Return `tunnelUrl`.

**Bug fixed (INT-1370):** Returning success while writing only to a stale HTML board and not to Cloudflare caused 502s and wrong-machine content. The board MUST be generated from live CF API reads, not maintained as a separate source of truth.

---

## Hostname shape

```text
buzz-app-{slug}-{owner8}.aviz.co.il
```

- `{slug}` — sanitized agent display name (max ~48 chars).
- `{owner8}` — first 8 hex chars of owner pubkey.

Published on relay as kind **10100** `app_url` (full URL).

---

## Migration (Aug 2026 cutover)

| Step | Action |
|------|--------|
| 1 | Provision Avi's owner tunnel (`ownerPubkey` from Luf Desktop identity). |
| 2 | Re-register demo hostnames on Avi's tunnel with new `-{owner8}` suffix. |
| 3 | Update kind:10100 `app_url` on relay for affected agents. |
| 4 | Remove buzz-app ingress routes from shared `connect-local-aviz` (`904ca030…`). |
| 5 | Retain `connect-local-aviz` for Atlas worktree previews only (separate ingress set). |

**User impact:** Tabs using old hostnames (without `-{owner8}`) will break during cutover until Desktop re-registers or user re-creates the App. Communicate before migration.

---

## Atlas board

The HTML tunnel board MUST reflect Cloudflare API state (poll on each page load or cache ≤60s). Do not hand-edit routes that are not confirmed in CF.

Suggested board sections:

- **Owner tunnels** — from `GET …/cfd_tunnel` filtered `buzz-app-owner-*`.
- **Shared preview tunnel** — `connect-local-aviz` only (no buzz-app agent hostnames).
- **Per-tunnel ingress** — from `GET …/configurations`.

---

## Desktop verification (client-side)

Even after Atlas returns 200, Desktop polls the public URL and compares **SHA-256** of the response body to the local loopback origin (`verifyTunnelOrigin.ts`, `agent_app_tunnel_verify.rs`). Mismatch → provision failure (wrong connector or missing ingress).

Proof bar for release sign-off:

1. `curl -s http://127.0.0.1:PORT/ | shasum -a 256` equals public hostname hash.
2. Change local HTML → tunnel hash must change.

---

## Error responses

```json
{ "error": "human-readable message" }
```

| Code | When |
|------|------|
| 401 | Missing/invalid NIP-98 or pubkey mismatch |
| 403 | Hostname not allowed / wrong owner tunnel |
| 404 | Tunnel not found (after provision attempt) |
| 502 | CF API failure |
| 409 | Hostname owned by another tunnel |

---

## Open Atlas items (same release train)

- Fix **0-byte** unversioned `Eitan-Buzz.dmg` mirror on publish pipeline.
- Mobile re-validation at **0.7.10** head (`flutter pub get`, `analyze`, `test` on Atlas).
