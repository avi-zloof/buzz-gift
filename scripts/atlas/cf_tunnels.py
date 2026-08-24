"""Cloudflare Zero Trust tunnel helpers for per-owner agent App tunnels."""

from __future__ import annotations

import copy
import json
import urllib.error
import urllib.request
from pathlib import Path
from typing import Any

CF_TOKEN_PATH = Path.home() / ".atrium" / "cloudflare-api.token"
ZONE_NAME = "aviz.co.il"


class CloudflareError(RuntimeError):
    """Cloudflare API failure."""


def _token() -> str:
    if not CF_TOKEN_PATH.is_file():
        raise CloudflareError(f"missing {CF_TOKEN_PATH}")
    token = CF_TOKEN_PATH.read_text(encoding="utf-8").strip()
    if not token:
        raise CloudflareError("empty cloudflare token")
    return token


def cf_hit(method: str, url: str, payload: dict[str, Any] | None = None) -> dict[str, Any]:
    data = None if payload is None else json.dumps(payload).encode()
    headers = {"Authorization": f"Bearer {_token()}", "Content-Type": "application/json"}
    req = urllib.request.Request(url, data=data, headers=headers, method=method)
    try:
        with urllib.request.urlopen(req, timeout=20) as resp:
            return json.loads(resp.read())
    except urllib.error.HTTPError as exc:
        try:
            body = json.loads(exc.read())
        except Exception:
            body = {"success": False, "errors": [{"message": str(exc)}]}
        return body


def require_success(resp: dict[str, Any], action: str) -> dict[str, Any]:
    if not resp.get("success"):
        raise CloudflareError(f"{action} failed: {resp.get('errors')}")
    return resp


def zone_and_account() -> tuple[str, str]:
    zones = require_success(
        cf_hit("GET", f"https://api.cloudflare.com/client/v4/zones?name={ZONE_NAME}"),
        "zone lookup",
    )
    results = zones.get("result") or []
    if not results:
        raise CloudflareError("aviz.co.il zone not found")
    zone_id = results[0]["id"]
    account_id = (results[0].get("account") or {}).get("id")
    if not account_id:
        raise CloudflareError("missing account id")
    return zone_id, account_id


def list_tunnels(account_id: str, name: str) -> list[dict[str, Any]]:
    resp = require_success(
        cf_hit(
            "GET",
            f"https://api.cloudflare.com/client/v4/accounts/{account_id}/cfd_tunnel"
            f"?is_deleted=false&name={name}",
        ),
        "tunnel list",
    )
    result = resp.get("result") or []
    return [row for row in result if row.get("name") == name and not row.get("deleted_at")]


def create_tunnel(account_id: str, name: str) -> dict[str, Any]:
    resp = require_success(
        cf_hit(
            "POST",
            f"https://api.cloudflare.com/client/v4/accounts/{account_id}/cfd_tunnel",
            {"name": name, "config_src": "cloudflare"},
        ),
        "tunnel create",
    )
    result = resp.get("result") or {}
    if not result.get("id"):
        raise CloudflareError("tunnel create returned no id")
    return result


def tunnel_token(account_id: str, tunnel_id: str) -> str:
    resp = require_success(
        cf_hit(
            "GET",
            f"https://api.cloudflare.com/client/v4/accounts/{account_id}/cfd_tunnel/{tunnel_id}/token",
        ),
        "tunnel token",
    )
    result = resp.get("result")
    if isinstance(result, str) and result.strip():
        return result.strip()
    if isinstance(result, dict):
        token = str(result.get("token") or "").strip()
        if token:
            return token
    raise CloudflareError("tunnel token missing")


def ensure_owner_tunnel(name: str) -> tuple[str, str]:
    """Return (tunnel_id, connector_token). Never log the token."""
    _zone_id, account_id = zone_and_account()
    existing = list_tunnels(account_id, name)
    if existing:
        tunnel_id = str(existing[0]["id"])
    else:
        created = create_tunnel(account_id, name)
        tunnel_id = str(created["id"])
    return tunnel_id, tunnel_token(account_id, tunnel_id)


def get_tunnel_config(account_id: str, tunnel_id: str) -> dict[str, Any]:
    resp = require_success(
        cf_hit(
            "GET",
            f"https://api.cloudflare.com/client/v4/accounts/{account_id}/cfd_tunnel/{tunnel_id}/configurations",
        ),
        "tunnel get config",
    )
    return copy.deepcopy((resp.get("result") or {}).get("config") or {})


def put_tunnel_config(account_id: str, tunnel_id: str, cfg: dict[str, Any]) -> None:
    require_success(
        cf_hit(
            "PUT",
            f"https://api.cloudflare.com/client/v4/accounts/{account_id}/cfd_tunnel/{tunnel_id}/configurations",
            {"config": cfg},
        ),
        "tunnel put config",
    )


def ensure_hostname_ingress(
    tunnel_id: str,
    hostname: str,
    service: str,
) -> None:
    _zone_id, account_id = zone_and_account()
    cfg = get_tunnel_config(account_id, tunnel_id)
    ingress = list(cfg.get("ingress") or [])
    updated = False
    new_rows: list[dict[str, Any]] = []
    catch: dict[str, Any] | None = None
    for row in ingress:
        if not row.get("hostname"):
            catch = row
            continue
        if row.get("hostname") == hostname:
            new_rows.append({"hostname": hostname, "service": service})
            updated = True
        else:
            new_rows.append(row)
    if not updated:
        new_rows.append({"hostname": hostname, "service": service})
    if catch is None:
        catch = {"service": "http_status:404"}
    cfg["ingress"] = new_rows + [catch]
    put_tunnel_config(account_id, tunnel_id, cfg)

    verified = get_tunnel_config(account_id, tunnel_id)
    found = False
    for row in verified.get("ingress") or []:
        if row.get("hostname") == hostname and row.get("service") == service:
            found = True
            break
    if not found:
        raise CloudflareError(
            f"hostname {hostname} not present on tunnel {tunnel_id} after PUT"
        )


def ensure_dns_cname(hostname: str, tunnel_id: str) -> None:
    zone_id, _account_id = zone_and_account()
    target = f"{tunnel_id}.cfargotunnel.com"
    existing = require_success(
        cf_hit(
            "GET",
            f"https://api.cloudflare.com/client/v4/zones/{zone_id}/dns_records?name={hostname}",
        ),
        "dns lookup",
    )
    records = existing.get("result") or []
    if records:
        record = records[0]
        if record.get("type") == "CNAME" and record.get("content") == target:
            return
        require_success(
            cf_hit(
                "PUT",
                f"https://api.cloudflare.com/client/v4/zones/{zone_id}/dns_records/{record['id']}",
                {
                    "type": "CNAME",
                    "name": hostname,
                    "content": target,
                    "proxied": True,
                    "ttl": 1,
                },
            ),
            "dns update",
        )
        return
    require_success(
        cf_hit(
            "POST",
            f"https://api.cloudflare.com/client/v4/zones/{zone_id}/dns_records",
            {
                "type": "CNAME",
                "name": hostname,
                "content": target,
                "proxied": True,
                "ttl": 1,
            },
        ),
        "dns create",
    )
