# Atlas agent App tunnel registrar

Source of truth for `atlas.aviz.co.il` `POST /api/tunnel/provision` and
`POST /api/tunnel/register`. Live process is LaunchAgent
`com.local.atlas-preview-proxy` on Luf.

## Auth

Both endpoints require NIP-98 (`Authorization: Nostr <base64-event>`, kind 27235)
and `event.pubkey == body.ownerPubkey`. Empty or unsigned bodies return **401**.

## Deploy (Luf)

```bash
install -d ~/.local/lib/atlas-tunnel
cp scripts/atlas/*.py ~/.local/lib/atlas-tunnel/
# keep the LaunchAgent entrypoint
cat > ~/.local/bin/atlas-preview-proxy.py <<'EOF'
#!/usr/bin/env python3
import runpy
runpy.run_path("/Users/avi.zloof/.local/lib/atlas-tunnel/atlas-preview-proxy.py", run_name="__main__")
EOF
launchctl kickstart -k gui/$(id -u)/com.local.atlas-preview-proxy
```

Do **not** `pkill cloudflared` or bootout `com.local.connect-aviz-tunnel`.

## Tests

```bash
python3 -m unittest discover -s scripts/atlas -p 'test_*.py'
```
