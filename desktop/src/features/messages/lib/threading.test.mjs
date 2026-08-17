import assert from "node:assert/strict";
import test from "node:test";

import {
  collectParticipatingAgentPubkeys,
  resolveReplyRootId,
} from "./threading.ts";

const HUMAN = "aa".repeat(32);
const OTHER_HUMAN = "dd".repeat(32);
const AGENT = "bb".repeat(32);
const OTHER_AGENT = "cc".repeat(32);

function isAgentPubkey(pubkey) {
  const normalized = pubkey.trim().toLowerCase();
  return normalized === AGENT || normalized === OTHER_AGENT;
}

function event(id, pubkey, tags = []) {
  return {
    id,
    pubkey,
    created_at: 1_700_000_000,
    kind: 9,
    tags,
    content: "",
    sig: "sig",
  };
}

test("reply to a human in an agent thread still includes the agent p-tag", () => {
  const root = event("root1", HUMAN, [
    ["h", "ch"],
    ["p", AGENT],
  ]);
  const agentReply = event("reply-agent", AGENT, [
    ["h", "ch"],
    ["e", "root1", "", "reply"],
  ]);
  const humanReply = event("reply-human", OTHER_HUMAN, [
    ["h", "ch"],
    ["e", "root1", "", "root"],
    ["e", "reply-agent", "", "reply"],
    ["p", OTHER_HUMAN],
  ]);

  const participating = collectParticipatingAgentPubkeys(
    [root, agentReply, humanReply],
    resolveReplyRootId(humanReply.id, [root, agentReply, humanReply]),
    isAgentPubkey,
  );

  assert.deepEqual(participating, [AGENT]);
});

test("top-level send does not auto-tag channel agents", () => {
  const topLevel = event("top1", HUMAN, [["h", "ch"]]);
  const unrelatedAgent = event("other-agent-msg", OTHER_AGENT, [["h", "ch"]]);
  const otherThreadRoot = event("other-root", HUMAN, [
    ["h", "ch"],
    ["p", AGENT],
  ]);

  const participating = collectParticipatingAgentPubkeys(
    [topLevel, unrelatedAgent, otherThreadRoot],
    topLevel.id,
    isAgentPubkey,
  );

  assert.deepEqual(participating, []);
});

test("humans in a thread are not auto-tagged", () => {
  const root = event("root1", HUMAN, [
    ["h", "ch"],
    ["p", AGENT],
    ["p", OTHER_HUMAN],
  ]);
  const humanReply = event("reply-human", OTHER_HUMAN, [
    ["h", "ch"],
    ["e", "root1", "", "reply"],
    ["p", HUMAN],
  ]);

  const participating = collectParticipatingAgentPubkeys(
    [root, humanReply],
    "root1",
    isAgentPubkey,
  );

  assert.deepEqual(participating, [AGENT]);
  assert.ok(!participating.includes(HUMAN));
  assert.ok(!participating.includes(OTHER_HUMAN));
});
