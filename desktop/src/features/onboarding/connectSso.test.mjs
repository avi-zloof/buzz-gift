import assert from "node:assert/strict";
import test from "node:test";

import {
  applyConnectCodeInput,
  connectSsoAdvanceToCode,
  connectSsoSubmitLabel,
  isCompleteConnectCode,
  isConnectSsoPath,
  normalizeConnectCode,
} from "./connectSso.ts";

test("pathname_gate_is_connect_only", () => {
  assert.equal(isConnectSsoPath("/connect"), true);
  assert.equal(isConnectSsoPath("/connect/"), true);
  assert.equal(isConnectSsoPath("/app"), false);
  assert.equal(isConnectSsoPath("/app/"), false);
  assert.equal(isConnectSsoPath("/app/connect"), false);
  assert.equal(isConnectSsoPath("/connect/email"), false);
});

test("form_starts_on_email_then_advances_to_code", () => {
  const stage = "email";
  assert.equal(connectSsoSubmitLabel(stage), "Send code");
  const next = connectSsoAdvanceToCode();
  assert.equal(next, "code");
  assert.equal(connectSsoSubmitLabel(next), "Verify");
});

test("code_input_strips_non_digits_and_autosubmits_at_four", () => {
  assert.equal(normalizeConnectCode("12a-3"), "123");
  assert.equal(isCompleteConnectCode("123"), false);
  const partial = applyConnectCodeInput("12x3");
  assert.deepEqual(partial, { code: "123", autoSubmit: false });
  const complete = applyConnectCodeInput(" 04-21 ");
  assert.deepEqual(complete, { code: "0421", autoSubmit: true });
});
