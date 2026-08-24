#!/usr/bin/env python3
"""Host-based reverse proxy and NIP-98 tunnel registrar for atlas.aviz.co.il.

Reads ~/.atrium/atlas-preview-routes.json (mtime reload).
  atlas.aviz.co.il              → directory of live routes
  {project}-int-{n}.aviz.co.il → 127.0.0.1:{port}
  POST /api/tunnel/provision    → NIP-98 + ownerPubkey bind → owner tunnel token
  POST /api/tunnel/register     → NIP-98 + ownerPubkey bind → owner-tunnel hostname

Worktree preview register stays on the `atlas-preview` CLI (writes the JSON).
Do not attach this to agent -p. LaunchAgent owns it.
"""
from __future__ import annotations

import argparse
import json
import socket
import sys
import threading
from http.client import HTTPConnection
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import urlparse

_HERE = Path(__file__).resolve().parent
if str(_HERE) not in sys.path:
    sys.path.insert(0, str(_HERE))

from cf_tunnels import CloudflareError, ensure_dns_cname, ensure_hostname_ingress, ensure_owner_tunnel
from nip98 import Nip98Error, verify_nostr_authorization
from owner_bind import (
    OwnerBindError,
    assert_hostname_for_owner,
    assert_signer_owns,
    normalize_owner_pubkey,
    tunnel_name_for_owner,
)

ROUTES_PATH = Path.home() / ".atrium" / "atlas-preview-routes.json"

ATLAS_ROOTS = {
    "atlas.aviz.co.il",
    "atlas.aviz.co.il:443",
    "127.0.0.1",
    "localhost",
}

_lock = threading.Lock()
_routes: dict[str, dict] = {}
_mtime = 0.0


def _pipe(src: socket.socket, dst: socket.socket) -> None:
    try:
        while True:
            data = src.recv(65536)
            if not data:
                break
            dst.sendall(data)
    except OSError:
        pass
    finally:
        try:
            dst.shutdown(socket.SHUT_WR)
        except OSError:
            pass


def load_routes() -> dict[str, dict]:
    global _routes, _mtime
    try:
        st = ROUTES_PATH.stat()
    except OSError:
        with _lock:
            _routes = {}
            _mtime = 0.0
        return {}
    with _lock:
        if st.st_mtime == _mtime:
            return dict(_routes)
        try:
            data = json.loads(ROUTES_PATH.read_text(encoding="utf-8"))
        except (OSError, json.JSONDecodeError):
            return dict(_routes)
        routes = {}
        for row in data.get("routes") or []:
            host = str(row.get("host") or "").strip().lower()
            origin = str(row.get("origin") or "").strip()
            if not host or ":" not in origin:
                continue
            routes[host] = row
        _routes = routes
        _mtime = st.st_mtime
        return dict(routes)


def split_origin(origin: str) -> tuple[str, int]:
    host, _, port = origin.rpartition(":")
    return host or "127.0.0.1", int(port)


def directory_html(routes: dict[str, dict]) -> bytes:
    working = {
        (row.get("project"), row.get("issue"))
        for host, row in routes.items()
        if not str(host).endswith(".atlas.aviz.co.il")
    }
    rows = []
    for host in sorted(routes):
        row = routes[host]
        if str(host).endswith(".atlas.aviz.co.il") and (
            row.get("project"),
            row.get("issue"),
        ) in working:
            continue
        issue = row.get("issue") or ""
        project = row.get("project") or ""
        origin = row.get("origin") or ""
        url = f"https://{host}/"
        rows.append(
            f"<tr><td>{project}</td><td>{issue}</td>"
            f'<td><a href="{url}">{host}</a></td><td><code>{origin}</code></td></tr>'
        )
    body = "\n".join(rows) or "<tr><td colspan='4'>No worktree previews registered.</td></tr>"
    html = f"""<!doctype html>
<html><head><meta charset="utf-8"><title>Atlas previews</title>
<style>
body {{ font-family: system-ui, sans-serif; margin: 2rem; color: #1e1e2e; }}
table {{ border-collapse: collapse; }}
td, th {{ border: 1px solid #ccc; padding: 0.4rem 0.7rem; text-align: left; }}
code {{ font-size: 0.9em; }}
</style></head>
<body>
<h1>atlas.aviz.co.il</h1>
<p>Worktree previews on this Mac. Stable lanes stay on
<code>buzz2</code> / <code>connect-dev</code> / <code>connect</code> /
<code>atrium-dev</code>.</p>
<p>Agent App tunnels require NIP-98 on
<code>POST /api/tunnel/provision</code> and <code>POST /api/tunnel/register</code>.
Empty or unsigned calls return <code>401</code>.</p>
<table>
<thead><tr><th>Project</th><th>Ticket</th><th>URL</th><th>Origin</th></tr></thead>
<tbody>
{body}
</tbody></table>
<p>Register: <code>atlas-preview register --project buzz --issue INT-1234 --origin 127.0.0.1:PORT</code></p>
</body></html>
"""
    return html.encode()


def request_url(handler: BaseHTTPRequestHandler) -> str:
    forwarded_proto = (handler.headers.get("X-Forwarded-Proto") or "").split(",")[0].strip()
    forwarded_host = (handler.headers.get("X-Forwarded-Host") or "").split(",")[0].strip()
    host = forwarded_host or (handler.headers.get("Host") or "").strip()
    proto = forwarded_proto or ("https" if host.startswith("atlas.aviz.co.il") else "http")
    path = handler.path.split("?", 1)[0]
    return f"{proto}://{host}{path}"


def local_service_url(raw_local: str) -> str:
    raw = (raw_local or "127.0.0.1:18780").strip()
    if raw.startswith("http://") or raw.startswith("https://"):
        parsed = urlparse(raw)
        host = parsed.hostname or "127.0.0.1"
        port = parsed.port or (443 if parsed.scheme == "https" else 80)
        return f"http://{host}:{port}"
    clean = raw.replace("https://", "").replace("http://", "").rstrip("/")
    if ":" not in clean:
        clean = f"{clean}:80"
    return f"http://{clean}"


def remember_route(host: str, origin: str, agent_name: str) -> None:
    try:
        routes_data = (
            json.loads(ROUTES_PATH.read_text(encoding="utf-8")) if ROUTES_PATH.is_file() else {"routes": []}
        )
    except Exception:
        routes_data = {"routes": []}
    if not isinstance(routes_data.get("routes"), list):
        routes_data["routes"] = []
    routes = [row for row in routes_data["routes"] if str(row.get("host")).lower() != host]
    routes.append(
        {
            "host": host,
            "origin": origin.replace("http://", "").replace("https://", ""),
            "project": "buzz-app",
            "issue": agent_name,
        }
    )
    routes_data["routes"] = routes
    ROUTES_PATH.parent.mkdir(parents=True, exist_ok=True)
    ROUTES_PATH.write_text(json.dumps(routes_data, indent=2) + "\n", encoding="utf-8")


class Handler(BaseHTTPRequestHandler):
    protocol_version = "HTTP/1.1"

    def log_message(self, fmt, *args):
        print("%s - %s" % (self.address_string(), fmt % args), file=sys.stderr)

    def _host(self) -> str:
        return (self.headers.get("Host") or "").split(":")[0].strip().lower()

    def _is_websocket(self) -> bool:
        conn = (self.headers.get("Connection") or "").lower()
        up = (self.headers.get("Upgrade") or "").lower()
        return "upgrade" in conn and up == "websocket"

    def _send(self, status: int, body: bytes, content_type: str) -> None:
        self.send_response(status)
        self.send_header("Content-Type", content_type)
        self.send_header("Content-Length", str(len(body)))
        self.send_header("Cache-Control", "no-store")
        self.send_header("Access-Control-Allow-Origin", "*")
        self.send_header("Access-Control-Allow-Methods", "GET, POST, PUT, DELETE, OPTIONS")
        self.send_header("Access-Control-Allow-Headers", "Content-Type, Authorization")
        self.end_headers()
        if self.command != "HEAD":
            self.wfile.write(body)

    def _send_json(self, status: int, payload: dict) -> None:
        self._send(status, json.dumps(payload).encode(), "application/json")

    def _proxy_websocket(self, origin_host: str, origin_port: int) -> None:
        upstream = socket.create_connection((origin_host, origin_port), timeout=30)
        req = f"{self.command} {self.path} HTTP/1.1\r\n".encode()
        for k, v in self.headers.items():
            req += f"{k}: {v}\r\n".encode()
        req += b"\r\n"
        upstream.sendall(req)
        client = self.connection
        t = threading.Thread(target=_pipe, args=(client, upstream), daemon=True)
        t.start()
        t.join()
        self.close_connection = True

    def _proxy_http(self, origin_host: str, origin_port: int) -> None:
        length = int(self.headers.get("Content-Length") or 0)
        payload = self.rfile.read(length) if length else None
        headers = {
            k: v
            for k, v in self.headers.items()
            if k.lower() not in ("content-length",)
        }
        try:
            conn = HTTPConnection(origin_host, origin_port, timeout=120)
            conn.request(self.command, self.path, body=payload, headers=headers)
            resp = conn.getresponse()
            data = resp.read()
            self.send_response(resp.status)
            for k, v in resp.getheaders():
                if k.lower() in ("transfer-encoding", "connection", "content-length"):
                    continue
                self.send_header(k, v)
            self.send_header("Content-Length", str(len(data)))
            self.send_header("Access-Control-Allow-Origin", "*")
            self.end_headers()
            if self.command != "HEAD":
                self.wfile.write(data)
            conn.close()
        except Exception as e:
            self._send(502, f"Bad Gateway: {e}\n".encode(), "text/plain")

    def _read_json_body(self) -> tuple[bytes, dict]:
        length = int(self.headers.get("Content-Length") or 0)
        payload = self.rfile.read(length) if length else b"{}"
        try:
            data = json.loads(payload.decode("utf-8"))
        except Exception as err:
            raise ValueError(f"invalid json: {err}") from err
        if not isinstance(data, dict):
            raise ValueError("json body must be an object")
        return payload, data

    def _authenticate(self, body: bytes) -> str:
        return verify_nostr_authorization(
            self.headers.get("Authorization"),
            request_url(self),
            "POST",
            body,
            require_payload=True,
        )

    def _handle_provision(self) -> None:
        try:
            body, data = self._read_json_body()
        except ValueError as err:
            self._send_json(400, {"error": str(err)})
            return
        try:
            signer = self._authenticate(body)
            owner = assert_signer_owns(signer, data.get("ownerPubkey"))
        except Nip98Error:
            self._send_json(401, {"error": "unauthorized"})
            return
        except OwnerBindError:
            self._send_json(401, {"error": "unauthorized"})
            return
        name = tunnel_name_for_owner(owner)
        try:
            tunnel_id, connector_token = ensure_owner_tunnel(name)
        except CloudflareError as err:
            self.log_message("provision CF error: %s", err)
            self._send_json(502, {"error": "cloudflare tunnel provision failed"})
            return
        self._send_json(
            200,
            {
                "tunnelId": tunnel_id,
                "tunnelName": name,
                "connectorToken": connector_token,
                "tokenExpiresAt": None,
            },
        )

    def _handle_register(self) -> None:
        try:
            body, data = self._read_json_body()
        except ValueError as err:
            self._send_json(400, {"error": str(err)})
            return
        try:
            signer = self._authenticate(body)
            owner = assert_signer_owns(signer, data.get("ownerPubkey"))
            hostname = assert_hostname_for_owner(str(data.get("hostname") or ""), owner)
        except Nip98Error:
            self._send_json(401, {"error": "unauthorized"})
            return
        except OwnerBindError as err:
            message = str(err)
            if "hostname" in message:
                self._send_json(403, {"error": message})
            else:
                self._send_json(401, {"error": "unauthorized"})
            return

        agent_name = str(data.get("agentName") or "agent-app").strip() or "agent-app"
        service = local_service_url(str(data.get("localUrl") or ""))
        name = tunnel_name_for_owner(owner)
        try:
            tunnel_id, _token = ensure_owner_tunnel(name)
            ensure_hostname_ingress(tunnel_id, hostname, service)
            ensure_dns_cname(hostname, tunnel_id)
        except CloudflareError as err:
            self.log_message("register CF error: %s", err)
            self._send_json(502, {"error": "cloudflare tunnel register failed"})
            return
        remember_route(hostname, service, agent_name)
        self._send_json(200, {"tunnelUrl": f"https://{hostname}"})

    def _handle(self) -> None:
        host = self._host()
        routes = load_routes()
        if host in ATLAS_ROOTS or host == "atlas.aviz.co.il":
            path = self.path.split("?", 1)[0]
            if self.command == "POST" and path == "/api/tunnel/provision":
                self._handle_provision()
                return
            if self.command == "POST" and path == "/api/tunnel/register":
                self._handle_register()
                return
            if self.command == "POST" and path.startswith("/api/tunnel"):
                self._send_json(404, {"error": "unknown tunnel endpoint"})
                return
            if self.command == "POST":
                self._send_json(404, {"error": "use POST /api/tunnel/register with NIP-98"})
                return
            self._send(200, directory_html(routes), "text/html; charset=utf-8")
            return
        row = routes.get(host)
        if not row:
            body = (
                f"No preview for Host={host}\n"
                "Register with atlas-preview, then retry.\n"
            ).encode()
            self._send(404, body, "text/plain")
            return
        origin_host, origin_port = split_origin(str(row["origin"]))
        if self._is_websocket():
            self.log_message("WS host=%s -> %s:%s", host, origin_host, origin_port)
            self._proxy_websocket(origin_host, origin_port)
            return
        self.log_message("HTTP host=%s -> %s:%s", host, origin_host, origin_port)
        self._proxy_http(origin_host, origin_port)

    def do_GET(self):
        self._handle()

    def do_POST(self):
        self._handle()

    def do_PUT(self):
        self._handle()

    def do_PATCH(self):
        self._handle()

    def do_DELETE(self):
        self._handle()

    def do_HEAD(self):
        self._handle()

    def do_OPTIONS(self):
        self.send_response(204)
        self.send_header("Access-Control-Allow-Origin", "*")
        self.send_header("Access-Control-Allow-Methods", "GET, POST, PUT, DELETE, OPTIONS")
        self.send_header("Access-Control-Allow-Headers", "Content-Type, Authorization")
        self.send_header("Content-Length", "0")
        self.end_headers()


def main() -> int:
    parser = argparse.ArgumentParser()
    parser.add_argument("--listen", default="127.0.0.1:8780")
    args = parser.parse_args()
    bind_host, _, bind_port = args.listen.rpartition(":")
    httpd = ThreadingHTTPServer((bind_host or "127.0.0.1", int(bind_port)), Handler)
    print(f"atlas-preview-proxy listen={args.listen} routes={ROUTES_PATH}", file=sys.stderr)
    httpd.serve_forever()
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
