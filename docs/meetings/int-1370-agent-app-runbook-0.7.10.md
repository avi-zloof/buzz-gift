# INT-1370 agent App tabs — Eitan-Buzz 0.7.10 runbook

**0.7.10 is published and downloadable.** `Eitan.Buzz_0.7.10_aarch64.app.tar.gz` returns HTTP 200 / 78,518,148 bytes on GET. Every object at `updates.aviz.co.il` returns `content-length: 0` on **HEAD** — this is a delivery-path bug, not empty files. **Never gate a release on `curl -sI`**; use `curl -o /dev/null -w '%{size_download}'`.

Install from Settings → Check for Updates, or:

```bash
curl -fsSL https://updates.aviz.co.il/assets/desktop-updates/install-eitan-buzz.sh | bash -s -- --no-open
```

- Manifest: `https://updates.aviz.co.il/assets/desktop-updates/latest.json`
- App archive: `https://updates.aviz.co.il/assets/desktop-updates/Eitan.Buzz_0.7.10_aarch64.app.tar.gz`
- Versioned DMG: `https://updates.aviz.co.il/assets/desktop-updates/Eitan-Buzz_0.7.10_aarch64.dmg` (~76.7 MB on GET)
- Unversioned DMG mirror: `https://updates.aviz.co.il/assets/desktop-updates/Eitan-Buzz.dmg` — same GET size; the earlier “0-byte mirror” item is **void** (HEAD illusion).

Remaining Atlas blocker is the **web client only**: `buzz2.aviz.co.il/app/` still serves a pre-tab bundle and needs a fresh `pnpm build:web` → `desktop/dist` deploy. Desktop needs no Atlas publish action — just install. [PR #77](https://github.com/avi-zloof/buzz/pull/77) verifies via Range/GET instead of HEAD (`scripts/verify-eitan-desktop-updates-public.sh`).

Web client (tabs read kind:10100): `https://buzz2.aviz.co.il/app/`

---

## Prerequisite: local connector (0.7.10+)

> **Architecture note:** A single shared org tunnel cannot work for many owners — see [`docs/architecture/agent-app-tunnel-topology.md`](../../architecture/agent-app-tunnel-topology.md). Today's demo uses a temporary single-connector workaround on `connect-local-aviz`.

Agent App tunnels use named tunnel **`connect-local-aviz`** (Cloudflare tunnel UUID `904ca030-6e33-48df-852a-6f1007baf246`). Ingress rules point at **`127.0.0.1:PORT` on whichever machine runs the connector** — not at Luf over LAN.

0.7.10 Desktop supervises `cloudflared tunnel run --token …` on launch using:

1. `~/.buzz/agent-app-tunnel.token` (preferred — Builder should install)
2. fallback `~/.atrium/cloudflare-tunnel.token` (connect-local-aviz)

**Before testing paths 1–2**, confirm only the **owner's** connector is active. If a stale connector runs elsewhere, tabs can show old HTML that does not match the current loopback origin.

Quick check after starting Desktop:

```bash
# Local loopback (path 1 demo uses :18780)
curl -s http://127.0.0.1:18780/ | shasum -a 256
# Public tunnel — hashes should match once the local connector owns the route
curl -s https://buzz-app-luf-app-1542.aviz.co.il/ | shasum -a 256
```

Or run `scripts/verify-agent-app-tunnel-origin.sh 18780 buzz-app-luf-app-1542.aviz.co.il` (exit 0 = pass).

**Falsifiable check:** edit the local demo HTML (e.g. add a unique HTML comment), re-fetch both URLs — tunnel hash must change with local. Matching hashes on unchanged static files is not enough if a foreign machine happens to serve the same bytes.

Atlas board (ingress truth): `https://atlas.aviz.co.il/` → Project **buzz-app** rows show hostname → `127.0.0.1:PORT`.

---

## Step 0 — Clean up old demo agents

In Desktop → **Agents**, delete (or archive) stale demo agents: `Luf-App-1542`, `Luf-Probe-828`, `google-agent`, etc.

Open `#general` on web — their App tabs should disappear within a few seconds.

---

## Step 1 — Path 1: existing loopback + tunnel (`--local-app-url`)

Demo origin on Luf (launchd stopgap, not product): `http://127.0.0.1:18780/`

In `#general`, mention **@Eitan-Builder** and send:

```
Create a smoke-test agent for me in #general (channel a5825002-c093-59a7-b4d4-e83dac0a398f):
- Display name: Luf-Path1-Tunnel
- System prompt: You are a smoke-test agent for path-1 local-app-url.
- local-app-url: http://127.0.0.1:18780/
```

Accept the Desktop draft → **Create & start**. Expect a **See tunnel** (or agent name) tab loading the path-1 page.

---

## Step 2 — Path 2: file on disk (`--local-app-path`)

```
Create a smoke-test agent for me in #general (channel a5825002-c093-59a7-b4d4-e83dac0a398f):
- Display name: Luf-Path2-File
- System prompt: You are a smoke-test agent for path-2 local-app-path.
- local-app-path: /Users/avizloof/Documents/github/buzz-wt-int-1370/desktop/scripts/int1370-path2-demo.html
```

Accept → **Create & start**. Desktop starts a Node static server, registers Atlas tunnel, publishes `app_url`.

---

## Step 3 — Path 3: public URL (`--app-url`)

```
Create a smoke-test agent for me in #general (channel a5825002-c093-59a7-b4d4-e83dac0a398f):
- Display name: Google-Agent
- System prompt: You are a smoke-test agent with an external App URL.
- app-url: https://google.com
```

No tunnel provisioning; tab embeds the public https URL directly.

---

## Step 4 — Durability (0.7.10): quit and relaunch

**This is the behaviour Avi asked for — do it deliberately.**

1. Complete Step 2 (`Luf-Path2-File`) so the agent has `agent_app` persisted (path, port, tunnel).
2. Note the tab loads correctly on web.
3. **Quit Eitan-Buzz completely** (Cmd+Q — not just close the window).
4. Relaunch Eitan-Buzz, wait for workspace init (~30s).
5. Re-open `#general` on web.

**Pass:** the path-2 tab still loads; `curl` loopback port matches the saved `localPort` in the agent record; tunnel URL still returns 200.

**Fail signals:** tab missing, 502 through tunnel, or tunnel HTML hash ≠ local loopback hash (wrong connector or restore did not run).

Optional: kill the static-server child in Activity Monitor — within ~45s the heal loop should respawn it (check Desktop logs / loopback probe).

---

## Verify published build (Atlas / release agent)

After 0.7.10 is published:

```bash
curl -s https://updates.aviz.co.il/assets/desktop-updates/latest.json | jq -r .version
# expect: 0.7.10

# GET size — never curl -sI
curl -o /dev/null -w '%{http_code} %{size_download}\n' \
  https://updates.aviz.co.il/assets/desktop-updates/Eitan.Buzz_0.7.10_aarch64.app.tar.gz
# expect: 200 78518148

# After install:
scripts/verify-eitan-desktop-tunnel-registrar.sh ~/Applications/Eitan-Buzz.app
/usr/libexec/PlistBuddy -c 'Print CFBundleShortVersionString' \
  ~/Applications/Eitan-Buzz.app/Contents/Info.plist
```

---

## Mobile

iOS/Android builds should be refreshed at the 0.7.10 head. Channel App tabs read kind:10100 `app_url` from relay — no local static server on mobile.
