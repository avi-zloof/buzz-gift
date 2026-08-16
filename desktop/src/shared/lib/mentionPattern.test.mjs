import assert from "node:assert/strict";
import test from "node:test";

import { buildMentionPattern } from "./mentionPattern.ts";

test("@Atlas-Agent is one match when Atlas is also a known name", () => {
  const pattern = buildMentionPattern(["Atlas", "Atlas-Agent"]);
  const matches = "@Atlas-Agent".match(pattern);
  assert.deepEqual(matches, ["@Atlas-Agent"]);
});

test("@Atlas alone still matches Atlas when Atlas-Agent is also known", () => {
  const pattern = buildMentionPattern(["Atlas", "Atlas-Agent"]);
  const matches = "@Atlas".match(pattern);
  assert.deepEqual(matches, ["@Atlas"]);
});

test("@Atrium-Agent stays a single hyphenated mention", () => {
  const pattern = buildMentionPattern(["Atrium-Agent"]);
  const matches = "@Atrium-Agent".match(pattern);
  assert.deepEqual(matches, ["@Atrium-Agent"]);
});
