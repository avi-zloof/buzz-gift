import assert from "node:assert/strict";
import test from "node:test";

import {
  collectHomeAlertItems,
  eligibleFeedNotificationItems,
  enrichFeedItemChannel,
  notificationBody,
  notificationTitle,
} from "./feed.ts";

const feedItem = (overrides = {}) => ({
  id: "event-id",
  kind: 46011,
  pubkey: "author",
  content: "Please review",
  createdAt: 1,
  channelId: "channel-id",
  channelName: "",
  channelType: undefined,
  tags: [["h", "channel-id"]],
  category: "needs_action",
  ...overrides,
});

const channels = [
  { id: "channel-id", name: "ship-room", channelType: "stream" },
];

test("enriches a feed notification with its loaded channel name", () => {
  const item = enrichFeedItemChannel(feedItem(), channels);

  assert.equal(item.channelName, "ship-room");
  assert.equal(item.channelType, "stream");
  assert.equal(notificationTitle(item), "Needs Action in #ship-room");
});

test("preserves feed-provided channel metadata", () => {
  const original = feedItem({
    channelName: "backend-name",
    channelType: "forum",
  });
  const item = enrichFeedItemChannel(original, channels);

  assert.equal(item, original);
  assert.equal(notificationTitle(item), "Needs Action in #backend-name");
});

test("falls back safely when the channel list has not loaded the channel", () => {
  const original = feedItem();
  const item = enrichFeedItemChannel(original, []);

  assert.equal(item, original);
  assert.equal(notificationTitle(item), "Needs Action");
});

test("does not replace direct-message notification titles", () => {
  const original = feedItem({ channelType: "dm" });
  const item = enrichFeedItemChannel(original, [
    { id: "channel-id", name: "not-a-title", channelType: "dm" },
  ]);

  assert.equal(notificationTitle(item, "Taylor"), "Taylor");
});

test("formats actionable titles for various event kinds and categories", () => {
  const approval = feedItem({
    kind: 46010,
    category: "needs_action",
    channelName: "ops",
  });
  assert.equal(
    notificationTitle(approval, "Taylor"),
    "Taylor requested approval in #ops",
  );
  assert.equal(notificationTitle(approval), "Approval requested in #ops");

  const reminder = feedItem({
    kind: 40007,
    category: "needs_action",
    channelName: "",
  });
  assert.equal(notificationTitle(reminder, "Bot"), "Reminder from Bot");
  assert.equal(notificationTitle(reminder), "Reminder due");

  const jobResult = feedItem({
    kind: 43004,
    category: "agent_activity",
    channelName: "agents",
  });
  assert.equal(
    notificationTitle(jobResult, "Sprig"),
    "Sprig finished a job in #agents",
  );
  assert.equal(notificationTitle(jobResult), "Job completed in #agents");

  const jobFailed = feedItem({
    kind: 43006,
    category: "agent_activity",
    channelName: "agents",
  });
  assert.equal(
    notificationTitle(jobFailed, "Sprig"),
    "Sprig: job failed in #agents",
  );

  const pullRequest = feedItem({
    kind: 1618,
    category: "needs_action",
    channelName: "buzz",
  });
  assert.equal(
    notificationTitle(pullRequest, "Alice"),
    "Alice opened a pull request in #buzz",
  );

  const issue = feedItem({
    kind: 1621,
    category: "needs_action",
    channelName: "buzz",
  });
  assert.equal(notificationTitle(issue, "Bob"), "Bob opened an issue in #buzz");

  const forumTopic = feedItem({
    kind: 45001,
    category: "activity",
    channelName: "forum",
  });
  assert.equal(
    notificationTitle(forumTopic, "Charlie"),
    "Charlie posted a topic in #forum",
  );

  const reply = feedItem({
    kind: 9,
    category: "activity",
    channelName: "general",
  });
  assert.equal(notificationTitle(reply, "Dana"), "Dana replied in #general");
  assert.equal(notificationTitle(reply), "New reply in #general");
});

test("formats actionable notification bodies with fallbacks", () => {
  const withContent = feedItem({ content: "Please review PR #42" });
  assert.equal(notificationBody(withContent), "Please review PR #42");

  const emptyApproval = feedItem({ kind: 46010, content: "" });
  assert.equal(
    notificationBody(emptyApproval),
    "A workflow is waiting for your approval.",
  );

  const emptyJob = feedItem({ kind: 43004, content: "" });
  assert.equal(notificationBody(emptyJob), "An agent finished a job.");

  const emptyPR = feedItem({ kind: 1618, content: "" });
  assert.equal(
    notificationBody(emptyPR),
    "A pull request is waiting for your review.",
  );

  const emptyActivity = feedItem({
    category: "activity",
    kind: 9,
    content: "",
  });
  assert.equal(
    notificationBody(emptyActivity),
    "New activity in your conversation.",
  );
});

test("collectHomeAlertItems includes all 4 categories", () => {
  const mention = feedItem({ id: "m", category: "mention" });
  const needsAction = feedItem({ id: "n", category: "needs_action" });
  const agentActivity = feedItem({ id: "a", category: "agent_activity" });
  const activity = feedItem({ id: "v", category: "activity" });

  const collected = collectHomeAlertItems({
    feed: {
      mentions: [mention],
      needsAction: [needsAction],
      agentActivity: [agentActivity],
      activity: [activity],
    },
  });

  assert.deepEqual(
    collected.map((item) => item.id),
    ["m", "n", "a", "v"],
  );
});

const feedResponse = (
  mentions = [],
  needsAction = [],
  agentActivity = [],
  activity = [],
) => ({
  feed: { mentions, needsAction, agentActivity, activity },
});

const allSlots = {
  mentions: true,
  needsAction: true,
  agentActivity: true,
  activity: true,
};

test("excludes a DM mention whose feed item is missing channel metadata but whose channel is loaded", () => {
  // The backend feed emits channel_type: None and channel_name: "" for DMs;
  // the DM-exclusion guard must resolve the type from the channel list
  // BEFORE filtering, or every DM double-notifies alongside the WS path.
  const dmItem = feedItem({
    category: "mention",
    channelId: "dm-channel",
    channelName: "",
    channelType: undefined,
  });
  const items = eligibleFeedNotificationItems(
    feedResponse([dmItem]),
    allSlots,
    [{ id: "dm-channel", name: "alice-tyler", channelType: "dm" }],
  );

  assert.equal(items.length, 0);
});

test("keeps a mention eligible when its channel is not in the loaded channel list", () => {
  // Unknown DM channels get no WS notification (handleDmEvent bails on
  // unknown channels), so the feed path must remain the failover.
  const unknownItem = feedItem({
    category: "mention",
    channelId: "brand-new-dm",
    channelName: "",
    channelType: undefined,
  });
  const items = eligibleFeedNotificationItems(
    feedResponse([unknownItem]),
    allSlots,
    [{ id: "some-other-channel", name: "general", channelType: "stream" }],
  );

  assert.equal(items.length, 1);
  assert.equal(items[0].id, unknownItem.id);
});

test("resolves and excludes a DM whose feed item has a name but no type", () => {
  const namedItem = feedItem({
    category: "mention",
    channelId: "dm-channel",
    channelName: "alice-tyler",
    channelType: undefined,
  });
  const items = eligibleFeedNotificationItems(
    feedResponse([namedItem]),
    allSlots,
    [{ id: "dm-channel", name: "alice-tyler", channelType: "dm" }],
  );

  assert.equal(items.length, 0);
});
