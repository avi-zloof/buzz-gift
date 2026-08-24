# Atlas agent App tunnel API

**Status:** Implemented on Luf Atlas preview proxy (INT-1370)  
**Naming (Avi approved 2026-08-24):** Cloudflare tunnel `buzz-app-owner-{owner8}`  
**Source:** `scripts/atlas/` (NIP-98 + ownerPubkey bind + per-owner Cloudflare tunnels)  
**Client:** Desktop 0.7.11+ (`desktop/src/features/agents/lib/atlasTunnelClient.ts`, `agent_app_tunnel_api.rs`)  
**Plan of record:** [`docs/architecture/agent-app-tunnel-topology.md`](../architecture/agent-app-tunnel-topology.md)

Atlas holds the Cloudflare account API token. Desktop never receives master credentials — only a **scoped connector token** per owner tunnel.

---

## Authentication (security boundary)

Every tunnel endpoint is **POST** with **NIP-98** (`Authorization: Nostr <base64-event>`, kind **27235**).

Atlas MUST:

1. Verify the NIP-98 event signature.
2. Verify `created_at` within ±60s.
3. Verify `u` tag equals the full request URL (including path).
4. Verify `method` tag equals `POST`.
5. Verify `payload` tag equals SHA-256 hex of the raw request body.
6. **Reject unless `event.pubkey` (hex, lowercase) equals `ownerPubkey` in the JSON body.**

Without (6), a caller could provision or register hostnames for another owner's tunnel — hijacking their intranet tab or pointing their hostname at the attacker's machine.

Empty, unsigned, or pubkey-mismatch requests return **401** `{ "error": "unauthorized" }`.

Reference verification (relay pattern): `crates/buzz-auth/src/nip98.rs`; Desktop signs identically to `desktop/src/shared/api/invites.ts`.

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

Tunnel name: `buzz-app-owner-{owner8}` where `{owner8}` is the first 8 hex chars of `ownerPubkey`.

1. Normalize `ownerPubkey` → lowercase hex; derive `owner8 = pubkey[0..8]`.
2. Cloudflare API: `POST /accounts/{account_id}/cfd_tunnel` with `config_src: "cloudflare"`, `name: buzz-app-owner-{owner8}`. If it exists, list by name.
3. `GET /accounts/{account_id}/cfd_tunnel/{tunnel_id}/token` → return `connectorToken`.
4. Do **not** log token body. Do **not** persist token in HTML board.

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

Hostname shape (required):

```text
buzz-app-{slug}-{owner8}.aviz.co.il
```

Hostnames without `-{owner8}` return **403**. Shared-tunnel demo names stay on existing routes until cutover.

### Response (200)

```json
{ "tunnelUrl": "https://buzz-app-my-agent-70e4fe10.aviz.co.il" }
```

### Atlas implementation (must be honest)

1. Auth: NIP-98 + `event.pubkey == ownerPubkey`.
2. Resolve owner tunnel (`buzz-app-owner-{owner8}`); call `/provision` logic if missing.
3. Parse port from `localUrl`; build ingress rule `hostname → http://127.0.0.1:{port}`.
4. `PUT /accounts/{account_id}/cfd_tunnel/{tunnel_id}/configurations` — merge hostname into **this tunnel's** ingress only.
5. DNS: CNAME `buzz-app-…` → `{tunnel-id}.cfargotunnel.com`.
6. **Verify before 200:** read back configurations and assert the hostname route exists with the expected service URL. If verification fails → **4xx/5xx**, not `{status: registered}`.
7. Return `tunnelUrl`.

---

## Worktree previews (unchanged)

`atlas-preview register --project … --issue INT-NNNN --origin 127.0.0.1:PORT` still writes
`~/.atrium/atlas-preview-routes.json`. Those hostnames stay on the Atlas preview tunnel.
Do not put end-user `buzz-app-*` agent hostnames on `connect-local-aviz`.

---

## Desktop verification (client-side)

Even after Atlas returns 200, Desktop polls the public URL and compares **SHA-256** of the response body to the local loopback origin (`verifyTunnelOrigin.ts`, `agent_app_tunnel_verify.rs`). Mismatch → provision failure.

---

## Error responses

```json
{ "error": "human-readable message" }
```

| Code | When |
|------|------|
| 401 | Missing/invalid NIP-98 or pubkey mismatch |
| 403 | Hostname missing owner8 / not this owner's suffix |
| 502 | Cloudflare API failure |
