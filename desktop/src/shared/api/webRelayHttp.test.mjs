import assert from "node:assert/strict";
import test from "node:test";

import {
  isPGatedFilterAuthorized,
  P_GATED_REJECTION_MESSAGE,
} from "./webRelayPgGate.ts";

test("p-gated filters require own #p tag", () => {
  const pubkey = "abc".repeat(21);
  assert.equal(
    isPGatedFilterAuthorized({ kinds: [30622], "#p": [pubkey] }, pubkey),
    true,
  );
  assert.equal(
    isPGatedFilterAuthorized({ kinds: [30622], "#p": ["other"] }, pubkey),
    false,
  );
});

test("non p-gated filters pass without #p", () => {
  const pubkey = "abc".repeat(21);
  assert.equal(
    isPGatedFilterAuthorized({ kinds: [9], "#h": ["channel"] }, pubkey),
    true,
  );
});

test("rejection message is stable", () => {
  assert.match(P_GATED_REJECTION_MESSAGE, /p-gated/);
});
