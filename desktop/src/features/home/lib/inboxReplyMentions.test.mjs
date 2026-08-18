import assert from "node:assert/strict";
import test from "node:test";

import { buildInboxReplyMentionPubkeys } from "./inboxReplyMentions.ts";

const AGENT = "aa".repeat(32);
const HUMAN = "bb".repeat(32);
const PEER = "cc".repeat(32);
const SENDER = "dd".repeat(32);

const isAgentPubkey = (pubkey) => pubkey.toLowerCase() === AGENT;

function streamChannel() {
  return {
    id: "channel-1",
    channelType: "stream",
    memberPubkeys: [],
    participantPubkeys: [],
  };
}

function dmChannel() {
  return {
    id: "dm-1",
    channelType: "dm",
    memberPubkeys: [PEER],
    participantPubkeys: [PEER],
  };
}

function threadEvent({
  id,
  pubkey,
  parentId,
  rootId,
  mentionPubkeys = [],
  authPubkey,
}) {
  const tags = [["h", "channel-1"]];
  if (authPubkey) {
    tags.push(["auth", authPubkey]);
  }
  if (parentId) {
    tags.push(["e", parentId, "", "reply"]);
  }
  if (rootId) {
    tags.push(["e", rootId, "", "root"]);
  }
  for (const mention of mentionPubkeys) {
    tags.push(["p", mention]);
  }
  return {
    id,
    pubkey,
    created_at: 1,
    kind: 9,
    tags,
    content: "hello",
  };
}

test("inbox reply merges participating agents without an explicit @", () => {
  const root = threadEvent({
    id: "root1",
    pubkey: HUMAN,
    parentId: null,
    rootId: null,
    mentionPubkeys: [AGENT],
  });
  const reply = threadEvent({
    id: "reply1",
    pubkey: AGENT,
    parentId: "root1",
    rootId: "root1",
  });

  const pubkeys = buildInboxReplyMentionPubkeys({
    channel: streamChannel(),
    senderPubkey: HUMAN,
    explicitMentionPubkeys: [],
    parentEventId: "reply1",
    channelMessages: [root],
    threadEvents: [reply],
    isAgentPubkey,
  });

  assert.deepEqual(pubkeys, [AGENT]);
});

test("inbox DM reply p-tags the other participant", () => {
  const pubkeys = buildInboxReplyMentionPubkeys({
    channel: dmChannel(),
    senderPubkey: SENDER,
    explicitMentionPubkeys: [],
    parentEventId: "msg1",
    channelMessages: [],
    threadEvents: [
      threadEvent({
        id: "msg1",
        pubkey: AGENT,
        parentId: null,
        rootId: null,
      }),
    ],
    isAgentPubkey,
  });

  assert.deepEqual(pubkeys.sort(), [AGENT, PEER].sort());
});

test("inbox reply keeps explicit @ mentions alongside thread agents", () => {
  const root = threadEvent({
    id: "root1",
    pubkey: HUMAN,
    parentId: null,
    rootId: null,
    mentionPubkeys: [AGENT],
  });

  const pubkeys = buildInboxReplyMentionPubkeys({
    channel: streamChannel(),
    senderPubkey: HUMAN,
    explicitMentionPubkeys: [PEER],
    parentEventId: "root1",
    channelMessages: [root],
    threadEvents: [],
    isAgentPubkey,
  });

  assert.deepEqual(pubkeys.sort(), [AGENT, PEER].sort());
});

test("inbox DM reply without a parent still p-tags the peer", () => {
  const pubkeys = buildInboxReplyMentionPubkeys({
    channel: dmChannel(),
    senderPubkey: SENDER,
    explicitMentionPubkeys: [],
    parentEventId: null,
    channelMessages: [],
    threadEvents: [],
    isAgentPubkey,
  });

  assert.deepEqual(pubkeys, [PEER]);
});

test("inbox reply tags unresolved remote agent using auth tag from thread event", () => {
  const UNRESOLVED_AGENT = "ee".repeat(32);
  const OWNER = "ff".repeat(32);

  const root = threadEvent({
    id: "root1",
    pubkey: HUMAN,
    parentId: null,
    rootId: null,
    mentionPubkeys: [UNRESOLVED_AGENT],
  });
  const reply = threadEvent({
    id: "reply1",
    pubkey: UNRESOLVED_AGENT,
    parentId: "root1",
    rootId: "root1",
    authPubkey: OWNER,
  });

  // isAgentPubkey returns false for UNRESOLVED_AGENT
  const pubkeys = buildInboxReplyMentionPubkeys({
    channel: streamChannel(),
    senderPubkey: HUMAN,
    explicitMentionPubkeys: [],
    parentEventId: "reply1",
    channelMessages: [root],
    threadEvents: [reply],
    isAgentPubkey: (pk) => pk === AGENT,
  });

  assert.deepEqual(pubkeys, [UNRESOLVED_AGENT]);
});
