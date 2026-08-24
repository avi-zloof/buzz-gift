"""Unit tests for Atlas ownerPubkey bind + hostname shape."""

from __future__ import annotations

import os
import sys
import unittest

HERE = os.path.dirname(os.path.abspath(__file__))
if HERE not in sys.path:
    sys.path.insert(0, HERE)

from owner_bind import (  # noqa: E402
    OwnerBindError,
    assert_hostname_for_owner,
    assert_signer_owns,
    hostname_owner8,
    owner8,
    tunnel_name_for_owner,
)

OWNER = "70e4fe10" + ("ab" * 28)


class OwnerBindTests(unittest.TestCase):
    def test_signer_must_match_body(self) -> None:
        other = "aa" * 32
        with self.assertRaises(OwnerBindError):
            assert_signer_owns(OWNER, other)
        self.assertEqual(assert_signer_owns(OWNER, OWNER), OWNER)

    def test_missing_owner_rejected(self) -> None:
        with self.assertRaises(OwnerBindError):
            assert_signer_owns(OWNER, None)

    def test_hostname_requires_owner8(self) -> None:
        with self.assertRaises(OwnerBindError):
            assert_hostname_for_owner("buzz-app-luf-app-1542.aviz.co.il", OWNER)
        host = assert_hostname_for_owner(
            "https://buzz-app-luf-app-1542-70e4fe10.aviz.co.il/", OWNER
        )
        self.assertEqual(host, "buzz-app-luf-app-1542-70e4fe10.aviz.co.il")

    def test_wrong_owner8_rejected(self) -> None:
        with self.assertRaises(OwnerBindError):
            assert_hostname_for_owner("buzz-app-demo-aaaaaaaa.aviz.co.il", OWNER)

    def test_helpers(self) -> None:
        self.assertEqual(owner8(OWNER), "70e4fe10")
        self.assertEqual(tunnel_name_for_owner(OWNER), "buzz-app-owner-70e4fe10")
        self.assertEqual(
            hostname_owner8("buzz-app-luf-app-1542-70e4fe10.aviz.co.il"),
            "70e4fe10",
        )
        self.assertIsNone(hostname_owner8("buzz-app-luf-app-1542.aviz.co.il"))


if __name__ == "__main__":
    unittest.main()
