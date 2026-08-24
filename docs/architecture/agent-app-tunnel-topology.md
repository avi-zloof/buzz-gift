# Agent App intranet tunnel topology

**Status:** Approved — tunnel name prefix `buzz-app-owner-{owner8}` (Avi, 2026-08-24)  
**Audience:** Avi, Builder/Atlas, Desktop engineers  
**Related:** `desktop/src/features/agents/lib/atlasTunnelClient.ts`, `docs/atlas/tunnel-api.md`, PR #75 / #76 / #79

---

## Problem

Agent App tabs expose an agent owner's **local loopback** origin (`127.0.0.1:PORT`) through a Cloudflare named tunnel and a gated `*.aviz.co.il` hostname.

Today's implementation registers every hostname on **one shared named tunnel** (`connect-local-aviz`, UUID `904ca030-…`). Atlas adds ingress rules of the form `hostname → http://127.0.0.1:PORT` to that tunnel. Each machine that runs `cloudflared tunnel run --token …` for that tunnel becomes a **replica**.

Cloudflare routes inbound traffic to a **geographically closest active replica** (up to 25 replicas per tunnel). Every replica uses the **same** ingress map, but `127.0.0.1` is interpreted on **whichever machine receives the request**. Two replicas ⇒ two different loopbacks ⇒ non-deterministic content.

This is not a bug in Desktop restore or Luf networking — it is the **wrong topology**. INT-1370 proved it on Luf (Aug 2026): local SHA256 `e57aa747…`, tunnel `ccc44ab4…` with ten consecutive fetches identical, while a foreign connector on the same tunnel ID served stale HTML from its own loopback.

In an org where many people run agents, a shared tunnel means users can **intermittently serve each other's local sites**. Slug collisions (`buzz-app-research-helper.aviz.co.il`) make that worse: two people naming an agent the same thing share one hostname on one tunnel map.

---

## Recommendation

**One named Cloudflare tunnel per owner identity (Nostr pubkey), not one tunnel for the whole org.**

| Layer | Responsibility |
|-------|----------------|
| **Atlas** | Holds Cloudflare account API token. Creates/looks up owner tunnel, adds hostname ingress + DNS, returns **connector token** to Desktop. Never ships master credentials to clients. |
| **Desktop (owner machine)** | Stores connector token at `~/.buzz/agent-app-tunnel.token`, supervises `cloudflared tunnel run --protocol http2 --token …`, persists per-agent loopback port/path, calls registrar on create/restore. |
| **Cloudflare** | Routes each hostname only to the tunnel it was configured on — which has **at most one owner's connectors** in production (see multi-device below). |

### Hostname shape (collision-safe)

Keep the intranet suffix (`.aviz.co.il`) and gate. Encode owner in the hostname:

```text
buzz-app-{slug}-{owner8}.aviz.co.il
```

- `{slug}` — sanitized agent display name (current slug rules, max ~48 chars).
- `{owner8}` — first 8 hex chars of owner's pubkey (or stable hash prefix).

Examples: `buzz-app-luf-app-1542-70e4fe10.aviz.co.il`.

**kind:10100 `app_url`** publishes the full URL; clients do not infer owner from slug alone.

Alternative `{owner8}-buzz-app-{slug}` — same properties; pick one and document in Confluence SoT.

### Atlas provisioning flow

**1. Ensure owner tunnel (new endpoint or first step of register)**

```http
POST /api/tunnel/provision
{ "ownerPubkey": "<64-hex>" }
→ {
  "tunnelId": "...",
  "tunnelName": "buzz-app-owner-70e4fe10",
  "connectorToken": "<write-once to ~/.buzz/agent-app-tunnel.token>",
  "tokenExpiresAt": null
}
```

Atlas implementation (Cloudflare API — [create tunnel](https://developers.cloudflare.com/cloudflare-one/networks/connectors/cloudflare-tunnel/get-started/create-remote-tunnel-api/)):

1. `POST /accounts/{account_id}/cfd_tunnel` with `config_src: "cloudflare"`, name `buzz-app-owner-{owner8}`.
2. If exists, `GET …/cfd_tunnel/{id}/token` for a fresh connector token.
3. Return token to Desktop **once per provision**; Desktop writes `~/.buzz/agent-app-tunnel.token` (0600). Atlas does not log token body.

Permissions needed on Atlas service token: **Cloudflare Tunnel Write**, **DNS Edit** on `aviz.co.il`.

**2. Register agent hostname (evolve existing endpoint)**

```http
POST /api/tunnel/register
{
  "ownerPubkey": "<64-hex>",
  "hostname": "buzz-app-my-agent-70e4fe10.aviz.co.il",
  "localUrl": "http://127.0.0.1:18780/",
  "agentName": "My Agent"
}
→ { "tunnelUrl": "https://…" }
```

Atlas must:

1. Resolve **owner tunnel** (provision if missing).
2. Parse port from `localUrl`; add **hostname route on that tunnel only** (`PUT …/cfd_tunnel/{id}/configurations` or equivalent ingress API).
3. Create/update DNS CNAME for hostname → `{tunnel-id}.cfargotunnel.com` (or existing intranet pattern).
4. Return `tunnelUrl`.
5. **Verify** the hostname route exists in Cloudflare before returning success — do not write only to the Atlas HTML board (that board has drifted from live CF config during INT-1370).

**Auth:** Registrar must verify `ownerPubkey` matches the authenticated Desktop user (relay session / signed request). Do not allow registering hostnames on another owner's tunnel.

Desktop (0.7.10+) independently **polls the tunnel URL** and compares SHA-256 with the local loopback after register — a `{status: registered}` response alone is not trusted.

### Desktop changes (0.7.10+)

- Call `/api/tunnel/provision` on first agent App create (or when token missing).
- Include `ownerPubkey` on register; generate collision-safe hostname (`agentAppHostname.ts`).
- NIP-98 auth on all Atlas POSTs (`atlasTunnelClient.ts`, `agent_app_tunnel_api.rs`).
- Connector token only at `~/.buzz/agent-app-tunnel.token` (no shared org token fallback).
- Connector supervisor (`agent_app_connector.rs`) unchanged — `--protocol http2 --token-file`.
- Stop assuming `connect-local-aviz` in `AGENT_APP_TUNNEL_POLICY`.

**Prefix locked:** Cloudflare tunnel name is always `buzz-app-owner-{owner8}`. Public tab URL is `https://buzz-app-{slug}-{owner8}.aviz.co.il`. `{owner8}` is the first 8 hex chars of the Desktop owner's pubkey (same value in both names).

---

## Multi-device (same owner)

One tunnel per owner, multiple laptops:

- **Option A (simple):** Last machine to call `/provision` gets a new token; previous connector stops when user signs out or on explicit revoke. Only one active connector per owner tunnel in steady state.
- **Option B:** Multiple replicas allowed only if they are the **same user** and OK with geo routing between their devices (usually **no** for agent App — agent state is on one Desktop).

**Recommendation:** Option A — one active connector per owner; Desktop `ensure_running()` on the machine that owns the agents.

---

## Migration from `connect-local-aviz`

| Asset | Action |
|-------|--------|
| Existing demo hostnames (`buzz-app-luf-app-1542`, `buzz-app-int1370-file-demo`, …) | Re-register under Avi's owner tunnel after provision; update kind:10100 `app_url`. Old shared-tunnel routes **delete** after cutover. |
| Shared tunnel `connect-local-aviz` | Retain for **Atlas worktree previews only** if still needed — separate ingress set, **no** end-user agent hostnames. Document on Atlas board. |
| `~/.atrium/cloudflare-tunnel.token` on Luf | Replace with per-owner token from `/provision`; stop copying org-wide token. |
| Foreign connector on Builder Mac | Identify, document preview dependencies, stop for agent hostnames (immediate demo unblock). |

No automatic migration in Desktop 0.7.10 — manual Builder step + re-create/re-register agents.

---

## Scale and limits

From [Cloudflare One account limits](https://developers.cloudflare.com/cloudflare-one/account-limits/):

| Limit | Value | Implication |
|-------|-------|-------------|
| Tunnels per account | 1,000 (soft, increasable) | One tunnel per owner ⇒ ~1,000 owners before ask CF to raise. |
| Hostname + CIDR routes per account | 1,000 (shared) | **Tighter bound** if many agents per owner — each agent hostname is one route. 1,000 agents with public intranet tabs across the org hits this before tunnel count. Plan route lifecycle (delete on agent archive). |
| Replicas per tunnel | 25 | Irrelevant if one owner connector per tunnel. |

Bandwidth: no documented per-tunnel cap for Cloudflare Tunnel.

---

## Alternatives considered

### 1. Keep shared tunnel; "fix" routing

**Idea:** Sticky routing, single connector, or LAN to Luf.  
**Verdict:** CF does not route by hostname to a specific replica when ingress is all `127.0.0.1`. Forcing one global connector breaks multi-user entirely. **Reject.**

### 2. Per-machine tunnel (instead of per-owner)

**Idea:** Tunnel name includes machine ID / hostname.  
**Verdict:** Works for isolation; agent URLs change when user moves machines unless you re-register. Per-owner with one active machine is simpler for `app_url` stability. **Fallback** if owner-only proves ambiguous on shared workstations.

### 3. Path 3 only — user-supplied public URL

**Idea:** No Cloudflare; user hosts publicly.  
**Verdict:** Valid for production apps; does not replace intranet-gated demo/dev path. **Complement**, not replacement.

### 4. trycloudflare quick tunnels

**Verdict:** Already denied by policy (`AGENT_APP_TUNNEL_POLICY.denyPublicQuickTunnels`). Ephemeral, no gating. **Reject.**

### 5. Relay-terminated reverse proxy (no Cloudflare)

**Idea:** Relay reaches owner over VPN/WebRTC.  
**Verdict:** Large new infra; contradicts Atlas holding credentials today. **Defer** unless org drops Cloudflare.

---

## Immediate demo unblock (shared tunnel era)

Until per-owner tunnels ship:

1. Builder identifies foreign `904ca030…` connector; **reports** what its loopback serves (Atlas worktree previews).
2. Stop foreign connector if safe; **only Luf** runs `connect-local-aviz` for buzz-app hostnames.
3. Proof on Luf: `scripts/verify-agent-app-tunnel-origin.sh` + edit local HTML → tunnel hash must change.

This is a **temporary** measure — it does not scale to multiple owners.

---

## Verification discipline

Always validate tunnel origin with **SHA256** of response bodies, not visual inspection:

```bash
curl -s http://127.0.0.1:18780/ | shasum -a 256
curl -s https://buzz-app-….aviz.co.il/ | shasum -a 256
```

Then mutate local content and re-fetch. Matching static files on two machines can coincide; content-change test is mandatory.

---

## Decision (Avi, 2026-08-24)

1. **Per-owner tunnel** is the org model for agent App intranet tabs — **approved**.
2. Cloudflare tunnel name prefix **`buzz-app-owner-{owner8}`** — **approved**.
3. Hostname **`buzz-app-{slug}-{owner8}.aviz.co.il`** on kind:10100 — **approved**.

Example: pubkey `70e4fe10…` → tunnel `buzz-app-owner-70e4fe10`, tab `https://buzz-app-luf-app-1542-70e4fe10.aviz.co.il`.

Atlas `/provision` + NIP-98 `/register` are live. Desktop client ships in 0.7.11. Re-register existing demo hostnames after install, then drop buzz-app routes from shared `connect-local-aviz`.
