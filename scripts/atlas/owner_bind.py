"""Owner pubkey bind + collision-safe hostname rules for Atlas tunnel API."""

from __future__ import annotations

import re

OWNER_PUBKEY_RE = re.compile(r"^[0-9a-f]{64}$")


class OwnerBindError(ValueError):
    """ownerPubkey missing, malformed, or not bound to the NIP-98 signer."""


def normalize_owner_pubkey(raw: object) -> str:
    if not isinstance(raw, str):
        raise OwnerBindError("ownerPubkey is required")
    value = "".join(ch for ch in raw.strip().lower() if ch in "0123456789abcdef")
    if not OWNER_PUBKEY_RE.fullmatch(value):
        raise OwnerBindError("ownerPubkey must be 64 hex chars")
    return value


def owner8(pubkey: str) -> str:
    return normalize_owner_pubkey(pubkey)[:8]


def assert_signer_owns(signer_pubkey: str, owner_pubkey: object) -> str:
    owner = normalize_owner_pubkey(owner_pubkey)
    signer = normalize_owner_pubkey(signer_pubkey)
    if signer != owner:
        raise OwnerBindError("event.pubkey must equal body.ownerPubkey")
    return owner


def normalize_hostname(raw: str) -> str:
    host = raw.replace("https://", "").replace("http://", "").split("/")[0].strip().lower()
    return host


def hostname_owner8(hostname: str) -> str | None:
    host = normalize_hostname(hostname)
    if not host.endswith(".aviz.co.il"):
        return None
    label = host[: -len(".aviz.co.il")]
    parts = label.split("-")
    if len(parts) < 2:
        return None
    suffix = parts[-1]
    if re.fullmatch(r"[0-9a-f]{8}", suffix):
        return suffix
    return None


def assert_hostname_for_owner(hostname: str, pubkey: str) -> str:
    host = normalize_hostname(hostname)
    if not host.endswith(".aviz.co.il"):
        raise OwnerBindError("hostname must be under aviz.co.il")
    if not host.startswith("buzz-app-"):
        raise OwnerBindError("hostname must start with buzz-app-")
    expected = owner8(pubkey)
    got = hostname_owner8(host)
    if got != expected:
        raise OwnerBindError(
            f"hostname must end with -{expected}.aviz.co.il (owner8)"
        )
    return host


def tunnel_name_for_owner(pubkey: str) -> str:
    return f"buzz-app-owner-{owner8(pubkey)}"
