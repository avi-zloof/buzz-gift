import assert from "node:assert/strict";
import test from "node:test";

import {
  intendedAgentAppHostname,
  ownerPubkeyPrefix8,
} from "./agentAppHostname.ts";

test("ownerPubkeyPrefix8 takes first 8 hex chars lowercase", () => {
  assert.equal(ownerPubkeyPrefix8("70E4FE10ABCD1234"), "70e4fe10");
});

test("intendedAgentAppHostname includes slug and owner prefix", () => {
  assert.equal(
    intendedAgentAppHostname("Luf App 1542", "70e4fe10deadbeef"),
    "https://buzz-app-luf-app-1542-70e4fe10.aviz.co.il",
  );
});
