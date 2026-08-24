"""Unit tests for Atlas NIP-98 verification (no network)."""

from __future__ import annotations

import base64
import json
import os
import sys
import unittest

HERE = os.path.dirname(os.path.abspath(__file__))
if HERE not in sys.path:
    sys.path.insert(0, HERE)

from nip98 import (  # noqa: E402
    Nip98Error,
    normalize_url,
    sha256_hex,
    sign_nip98_event,
    verify_nip98_event,
    verify_nostr_authorization,
)

TEST_SECRET = "11" * 32
TEST_URL = "https://atlas.aviz.co.il/api/tunnel/register"
TEST_METHOD = "POST"


class Nip98Tests(unittest.TestCase):
    def test_valid_event_returns_pubkey(self) -> None:
        body = b'{"ownerPubkey":"abc"}'
        event = sign_nip98_event(TEST_SECRET, TEST_URL, TEST_METHOD, body)
        pubkey = verify_nip98_event(
            json.dumps(event), TEST_URL, TEST_METHOD, body, require_payload=True
        )
        self.assertEqual(pubkey, event["pubkey"])

    def test_wrong_kind_rejected(self) -> None:
        event = sign_nip98_event(TEST_SECRET, TEST_URL, TEST_METHOD, b"{}")
        event["kind"] = 1
        with self.assertRaises(Nip98Error):
            verify_nip98_event(json.dumps(event), TEST_URL, TEST_METHOD, b"{}")

    def test_url_mismatch_rejected(self) -> None:
        event = sign_nip98_event(
            TEST_SECRET, "https://atlas.aviz.co.il/api/tunnel/provision", TEST_METHOD, b"{}"
        )
        with self.assertRaises(Nip98Error):
            verify_nip98_event(json.dumps(event), TEST_URL, TEST_METHOD, b"{}")

    def test_method_mismatch_rejected(self) -> None:
        event = sign_nip98_event(TEST_SECRET, TEST_URL, "GET", b"{}")
        with self.assertRaises(Nip98Error):
            verify_nip98_event(json.dumps(event), TEST_URL, TEST_METHOD, b"{}")

    def test_payload_mismatch_rejected(self) -> None:
        event = sign_nip98_event(TEST_SECRET, TEST_URL, TEST_METHOD, b"hello")
        with self.assertRaises(Nip98Error):
            verify_nip98_event(
                json.dumps(event), TEST_URL, TEST_METHOD, b"world", require_payload=True
            )

    def test_require_payload_missing_rejected(self) -> None:
        event = sign_nip98_event(TEST_SECRET, TEST_URL, TEST_METHOD, None)
        with self.assertRaises(Nip98Error):
            verify_nip98_event(
                json.dumps(event), TEST_URL, TEST_METHOD, b"{}", require_payload=True
            )

    def test_expired_timestamp_rejected(self) -> None:
        event = sign_nip98_event(
            TEST_SECRET, TEST_URL, TEST_METHOD, b"{}", created_at=1_700_000_000
        )
        with self.assertRaises(Nip98Error):
            verify_nip98_event(
                json.dumps(event),
                TEST_URL,
                TEST_METHOD,
                b"{}",
                now=1_700_000_200,
            )

    def test_authorization_header_roundtrip(self) -> None:
        body = b'{"ownerPubkey":"aa"}'
        event = sign_nip98_event(TEST_SECRET, TEST_URL, TEST_METHOD, body)
        header = "Nostr " + base64.b64encode(json.dumps(event).encode()).decode()
        pubkey = verify_nostr_authorization(header, TEST_URL, TEST_METHOD, body)
        self.assertEqual(pubkey, event["pubkey"])

    def test_missing_authorization_rejected(self) -> None:
        with self.assertRaises(Nip98Error):
            verify_nostr_authorization(None, TEST_URL, TEST_METHOD, b"{}")

    def test_trailing_slash_normalized(self) -> None:
        self.assertEqual(
            normalize_url("https://atlas.aviz.co.il/api/tunnel/register/"),
            normalize_url("https://atlas.aviz.co.il/api/tunnel/register"),
        )

    def test_payload_hash_matches_helper(self) -> None:
        self.assertEqual(sha256_hex(b"hello"), sha256_hex(b"hello"))
        self.assertNotEqual(sha256_hex(b"hello"), sha256_hex(b"world"))


if __name__ == "__main__":
    unittest.main()
