import assert from "node:assert/strict";
import test from "node:test";

import { channelMembersFrom39002Event } from "./webChannelMembersParse.ts";

test("channelMembersFrom39002Event reads p-tags with roles", () => {
  const members = channelMembersFrom39002Event({
    id: "abc",
    kind: 39002,
    pubkey: "relay",
    created_at: 1,
    content: "",
    tags: [
      ["d", "channel-uuid"],
      ["p", "human-pk", "", "owner"],
      ["p", "agent-pk", "", "bot"],
      ["p", "human-pk", "", "owner"],
    ],
  });

  assert.equal(members.length, 2);
  assert.deepEqual(members[0], {
    pubkey: "human-pk",
    role: "owner",
    isAgent: false,
    joinedAt: "",
    displayName: null,
  });
  assert.deepEqual(members[1], {
    pubkey: "agent-pk",
    role: "bot",
    isAgent: true,
    joinedAt: "",
    displayName: null,
  });
});

test("channelMembersFrom39002Event defaults missing role to member", () => {
  const members = channelMembersFrom39002Event({
    id: "abc",
    kind: 39002,
    pubkey: "relay",
    created_at: 1,
    content: "",
    tags: [["d", "channel-uuid"], ["p", "member-pk"]],
  });

  assert.equal(members.length, 1);
  assert.equal(members[0].role, "member");
  assert.equal(members[0].isAgent, false);
});

test("channelMembersFrom39002Event requires d tag", () => {
  assert.throws(
    () =>
      channelMembersFrom39002Event({
        id: "abc",
        kind: 39002,
        pubkey: "relay",
        created_at: 1,
        content: "",
        tags: [["p", "member-pk"]],
      }),
    /missing required `d` tag/,
  );
});
