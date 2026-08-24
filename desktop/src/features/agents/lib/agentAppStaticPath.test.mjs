import assert from "node:assert/strict";
import test from "node:test";

import {
  agentAppStaticPathErrorMessage,
  validateAgentAppStaticPathInput,
} from "./agentAppStaticPath.ts";

test("validateAgentAppStaticPathInput rejects empty path", () => {
  const result = validateAgentAppStaticPathInput("   ");
  assert.equal(result.ok, false);
  if (!result.ok) {
    assert.equal(result.code, "empty");
    assert.equal(result.message, agentAppStaticPathErrorMessage("empty"));
  }
});

test("validateAgentAppStaticPathInput accepts trimmed path", () => {
  const result = validateAgentAppStaticPathInput("/tmp/demo");
  assert.equal(result.ok, true);
  if (result.ok) {
    assert.equal(result.resolvedPath, "/tmp/demo");
  }
});
