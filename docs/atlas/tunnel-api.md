# Atlas agent App tunnel API

**Status:** Implemented on Luf Atlas preview proxy (INT-1370)  
**Naming (Avi approved 2026-08-24):** Cloudflare tunnel `buzz-app-owner-{owner8}`  
**Source:** `scripts/atlas/` (NIP-98 + ownerPubkey bind + per-owner Cloudflare tunnels)  
**Client:** Desktop (`atlasTunnelClient.ts`, `agent_app_tunnel_api.rs` on PR #76)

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

Without (6), a caller could provision or register hostnames for another owner's tunnel.

Empty, unsigned, or pubkey-mismatch requests return **401** `{ "error": "unauthorized" }`.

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

---

## `POST /api/tunnel/register`

Add ingress for one agent App hostname on **that owner's tunnel only**, plus DNS.

Hostname shape (required):

```text
buzz-app-{slug}-{owner8}.aviz.co.il
```

Hostnames without `-{owner8}` return **403**. Shared-tunnel demo names stay on existing routes until cutover.

### Response (200)

```json
{ "tunnelUrl": "https://buzz-app-my-agent-70e4fe10.aviz.co.il" }
```

---

## Worktree previews (unchanged)

`atlas-preview register --project … --issue INT-NNNN --origin 127.0.0.1:PORT` still writes
`~/.atrium/atlas-preview-routes.json`. Those hostnames stay on the Atlas preview tunnel.
Do not put end-user `buzz-app-*` agent hostnames on `connect-local-aviz`.

---

## Error responses

| Code | When |
|------|------|
| 401 | Missing/invalid NIP-98 or pubkey mismatch |
| 403 | Hostname missing owner8 / not this owner's suffix |
| 502 | Cloudflare API failure |
