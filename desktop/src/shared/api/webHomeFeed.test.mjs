import assert from "node:assert/strict";
import test from "node:test";

import { fromRawFeedItem } from "./tauri.ts";
import {
  assembleWebHomeFeed,
  buildWebHomeFeedFilters,
  rawFeedItemFromEvent,
  WEB_HOME_FEED_MENTION_KINDS,
  WEB_HOME_FEED_NEEDS_ACTION_KINDS,
} from "./webHomeFeed.ts";

const PUBKEY = "ab".repeat(32);
const CHANNEL_ID = "channel-uuid";

const mentionEvent = {
  id: "mention-event",
  pubkey: "author-pk",
  created_at: 1_700_000_000,
  kind: 9,
  tags: [
    ["h", CHANNEL_ID],
    ["p", PUBKEY],
  ],
  content: "hey @you look at this",
  sig: "sig",
};

const needsActionEvent = {
  id: "approval-event",
  pubkey: "workflow-pk",
  created_at: 1_700_000_100,
  kind: 46010,
  tags: [
    ["h", CHANNEL_ID],
    ["p", PUBKEY],
  ],
  content: "Please approve the deploy",
  sig: "sig",
};

test("mention and needs-action filters always include kinds and signed-in #p", () => {
  const filters = buildWebHomeFeedFilters(PUBKEY, {
    limit: 50,
    types: "mentions,needs_action,activity,agent_activity",
  });

  assert.ok(filters.mention);
  assert.ok(filters.needsAction);
  assert.deepEqual(filters.mention["#p"], [PUBKEY]);
  assert.deepEqual(filters.needsAction["#p"], [PUBKEY]);
  assert.ok(Array.isArray(filters.mention.kinds));
  assert.ok(Array.isArray(filters.needsAction.kinds));
  assert.deepEqual(filters.mention.kinds, [...WEB_HOME_FEED_MENTION_KINDS]);
  assert.deepEqual(filters.needsAction.kinds, [
    ...WEB_HOME_FEED_NEEDS_ACTION_KINDS,
  ]);
  assert.equal(filters.mention.limit, 50);
  assert.equal(filters.needsAction.limit, 20);
});

test("types filter can skip mention or needs-action queries", () => {
  const mentionsOnly = buildWebHomeFeedFilters(PUBKEY, { types: "mentions" });
  assert.ok(mentionsOnly.mention);
  assert.equal(mentionsOnly.needsAction, null);

  const needsOnly = buildWebHomeFeedFilters(PUBKEY, {
    types: "needs_action",
  });
  assert.equal(needsOnly.mention, null);
  assert.ok(needsOnly.needsAction);
});

test("empty web home feed maps to total 0 with empty activity buckets", () => {
  const feed = assembleWebHomeFeed({
    mentionEvents: [],
    needsActionEvents: [],
    since: 0,
  });

  assert.deepEqual(feed.feed.mentions, []);
  assert.deepEqual(feed.feed.needsAction, []);
  assert.deepEqual(feed.feed.activity, []);
  assert.deepEqual(feed.feed.agentActivity, []);
  assert.equal(feed.meta.total, 0);
  assert.equal(feed.meta.since, 0);
});

test("mention events map through fromRawFeedItem-compatible snake_case", () => {
  const raw = rawFeedItemFromEvent(mentionEvent, "mention");
  const mapped = fromRawFeedItem(raw);
  const feed = assembleWebHomeFeed({
    mentionEvents: [mentionEvent],
    needsActionEvents: [],
  });

  assert.equal(raw.channel_id, CHANNEL_ID);
  assert.equal(raw.channel_name, "");
  assert.equal(raw.channel_type, null);
  assert.equal(raw.category, "mention");
  assert.deepEqual(mapped, feed.feed.mentions[0]);
  assert.equal(feed.feed.mentions[0].channelId, CHANNEL_ID);
  assert.equal(feed.feed.mentions[0].channelType, undefined);
  assert.equal(feed.feed.mentions[0].content, mentionEvent.content);
  assert.equal(feed.meta.total, 1);
  assert.deepEqual(feed.feed.needsAction, []);
});

test("needs-action events map into needsAction with category", () => {
  const feed = assembleWebHomeFeed({
    mentionEvents: [mentionEvent],
    needsActionEvents: [needsActionEvent],
    since: 42,
  });

  assert.equal(feed.feed.mentions.length, 1);
  assert.equal(feed.feed.needsAction.length, 1);
  assert.equal(feed.feed.needsAction[0].id, "approval-event");
  assert.equal(feed.feed.needsAction[0].category, "needs_action");
  assert.equal(feed.feed.needsAction[0].kind, 46010);
  assert.equal(feed.meta.total, 2);
  assert.equal(feed.meta.since, 42);
  assert.deepEqual(feed.feed.activity, []);
  assert.deepEqual(feed.feed.agentActivity, []);
});
