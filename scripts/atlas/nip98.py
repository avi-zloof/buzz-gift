"""NIP-98 (kind:27235) HTTP Auth verify + sign for Atlas tunnel endpoints.

Mirrors crates/buzz-auth/src/nip98.rs:
- kind 27235
- Schnorr signature
- created_at within ±60s
- u + method tags
- optional payload SHA-256 of the raw body (required by Atlas tunnel API)
"""

from __future__ import annotations

import hashlib
import json
import time
from dataclasses import dataclass
from typing import Any
from urllib.parse import urlparse, urlunparse

from coincurve.keys import PrivateKey, PublicKeyXOnly

HTTP_AUTH_KIND = 27235
TIMESTAMP_TOLERANCE_SECS = 60


class Nip98Error(ValueError):
    """Invalid NIP-98 Authorization header or event."""


def normalize_url(raw: str) -> str:
    parsed = urlparse(raw)
    if not parsed.scheme or not parsed.netloc:
        return raw.lower()
    path = parsed.path.rstrip("/")
    return urlunparse(
        (parsed.scheme.lower(), parsed.netloc.lower(), path, "", parsed.query, "")
    )


def serialize_event_id_payload(
    pubkey: str,
    created_at: int,
    kind: int,
    tags: list[list[str]],
    content: str,
) -> bytes:
    payload = [0, pubkey, created_at, kind, tags, content]
    return json.dumps(payload, separators=(",", ":"), ensure_ascii=False).encode("utf-8")


def event_id_hex(
    pubkey: str,
    created_at: int,
    kind: int,
    tags: list[list[str]],
    content: str,
) -> str:
    return hashlib.sha256(
        serialize_event_id_payload(pubkey, created_at, kind, tags, content)
    ).hexdigest()


def tag_value(tags: list[list[str]], name: str) -> str | None:
    for tag in tags:
        if len(tag) >= 2 and tag[0] == name:
            return tag[1]
    return None


def sha256_hex(data: bytes) -> str:
    return hashlib.sha256(data).hexdigest()


def verify_schnorr(pubkey_hex: str, message32: bytes, sig_hex: str) -> bool:
    try:
        pubkey = bytes.fromhex(pubkey_hex)
        sig = bytes.fromhex(sig_hex)
    except ValueError:
        return False
    if len(pubkey) != 32 or len(sig) != 64 or len(message32) != 32:
        return False
    try:
        return PublicKeyXOnly(pubkey).verify(sig, message32)
    except Exception:
        return False


@dataclass(frozen=True)
class Nip98Event:
    id: str
    pubkey: str
    created_at: int
    kind: int
    tags: list[list[str]]
    content: str
    sig: str

    @classmethod
    def from_json(cls, raw: str) -> Nip98Event:
        try:
            data = json.loads(raw)
        except json.JSONDecodeError as exc:
            raise Nip98Error(f"event JSON parse error: {exc}") from exc
        if not isinstance(data, dict):
            raise Nip98Error("event JSON must be an object")
        try:
            tags = data["tags"]
            if not isinstance(tags, list):
                raise Nip98Error("tags must be an array")
            norm_tags: list[list[str]] = []
            for tag in tags:
                if not isinstance(tag, list) or not tag:
                    raise Nip98Error("invalid tag")
                norm_tags.append([str(part) for part in tag])
            return cls(
                id=str(data["id"]),
                pubkey=str(data["pubkey"]).lower(),
                created_at=int(data["created_at"]),
                kind=int(data["kind"]),
                tags=norm_tags,
                content=str(data.get("content") or ""),
                sig=str(data["sig"]),
            )
        except (KeyError, TypeError, ValueError) as exc:
            raise Nip98Error(f"event JSON parse error: {exc}") from exc


def verify_nip98_event(
    event_json: str,
    expected_url: str,
    expected_method: str,
    body: bytes | None,
    *,
    require_payload: bool = False,
    now: int | None = None,
) -> str:
    """Return lowercase hex pubkey on success."""
    event = Nip98Event.from_json(event_json)
    if event.kind != HTTP_AUTH_KIND:
        raise Nip98Error(f"expected kind 27235, got {event.kind}")

    computed_id = event_id_hex(
        event.pubkey, event.created_at, event.kind, event.tags, event.content
    )
    if computed_id != event.id.lower():
        raise Nip98Error("event id mismatch")

    message32 = bytes.fromhex(computed_id)
    if not verify_schnorr(event.pubkey, message32, event.sig):
        raise Nip98Error("invalid Schnorr signature")

    current = int(time.time() if now is None else now)
    if abs(current - event.created_at) > TIMESTAMP_TOLERANCE_SECS:
        raise Nip98Error("event timestamp outside ±60s window")

    u_tag = tag_value(event.tags, "u")
    if not u_tag:
        raise Nip98Error("missing `u` tag")
    if normalize_url(u_tag) != normalize_url(expected_url):
        raise Nip98Error("URL mismatch")

    method_tag = tag_value(event.tags, "method")
    if not method_tag:
        raise Nip98Error("missing `method` tag")
    if method_tag.lower() != expected_method.lower():
        raise Nip98Error("method mismatch")

    payload_hex = tag_value(event.tags, "payload")
    if require_payload and not payload_hex:
        raise Nip98Error("missing `payload` tag")
    if payload_hex is not None and body is not None:
        if sha256_hex(body) != payload_hex.lower():
            raise Nip98Error("payload tag SHA-256 mismatch")

    return event.pubkey


def parse_nostr_authorization(header: str | None) -> str:
    if not header:
        raise Nip98Error("missing Authorization")
    parts = header.strip().split(None, 1)
    if len(parts) != 2 or parts[0].lower() != "nostr":
        raise Nip98Error("Authorization must be Nostr <base64-event>")
    try:
        import base64

        raw = base64.b64decode(parts[1], validate=True)
    except Exception as exc:
        raise Nip98Error("Authorization base64 decode failed") from exc
    return raw.decode("utf-8")


def verify_nostr_authorization(
    header: str | None,
    expected_url: str,
    expected_method: str,
    body: bytes | None,
    *,
    require_payload: bool = True,
    now: int | None = None,
) -> str:
    event_json = parse_nostr_authorization(header)
    return verify_nip98_event(
        event_json,
        expected_url,
        expected_method,
        body,
        require_payload=require_payload,
        now=now,
    )


def sign_nip98_event(
    secret_hex: str,
    url: str,
    method: str,
    body: bytes | None = None,
    *,
    created_at: int | None = None,
) -> dict[str, Any]:
    """Test helper: build a signed kind:27235 event."""
    secret = bytes.fromhex(secret_hex)
    if len(secret) != 32:
        raise Nip98Error("secret must be 32 bytes hex")
    key = PrivateKey(secret)
    pubkey = key.public_key.format(compressed=True)[1:].hex()
    tags = [["u", url], ["method", method.upper()]]
    if body is not None:
        tags.append(["payload", sha256_hex(body)])
    created = int(time.time() if created_at is None else created_at)
    content = ""
    event_id = event_id_hex(pubkey, created, HTTP_AUTH_KIND, tags, content)
    sig = key.sign_schnorr(bytes.fromhex(event_id)).hex()
    return {
        "id": event_id,
        "pubkey": pubkey,
        "created_at": created,
        "kind": HTTP_AUTH_KIND,
        "tags": tags,
        "content": content,
        "sig": sig,
    }
