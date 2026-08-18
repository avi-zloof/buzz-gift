import type { Channel, FeedItem, HomeFeedResponse } from "@/shared/api/types";
import {
  formatNotificationTitle,
  truncateNotificationBody,
} from "@/features/notifications/lib/notificationFormat";

export type NotificationChannel = Pick<Channel, "id" | "name" | "channelType">;

export function enrichFeedItemChannel(
  item: FeedItem,
  channels: readonly NotificationChannel[],
): FeedItem {
  const needsName = !item.channelName.trim();
  const needsType = item.channelType === undefined;
  if (!item.channelId || (!needsName && !needsType)) {
    return item;
  }

  const channel = channels.find((candidate) => candidate.id === item.channelId);
  if (!channel) {
    return item;
  }

  // Fill each missing field independently: the backend feed may supply a
  // channel name but no type (or vice versa), and the DM-exclusion filter in
  // eligibleFeedNotificationItems depends on channelType being resolved.
  return {
    ...item,
    channelName: needsName ? channel.name : item.channelName,
    channelType: needsType ? channel.channelType : item.channelType,
  };
}

export function notificationTitle(item: FeedItem, senderName?: string) {
  const channelLabel =
    item.channelType !== "dm" && item.channelName.trim()
      ? `#${item.channelName.trim()}`
      : null;

  if (item.channelType === "dm") {
    return senderName || "Direct message";
  }

  const name = senderName?.trim();

  // Specific kind checks
  if (item.kind === 46010) {
    return formatNotificationTitle({
      prefix: name ? `${name} requested approval` : "Approval requested",
      channelLabel,
    });
  }

  if (item.kind === 40007 || item.kind === 30300) {
    return formatNotificationTitle({
      prefix: name ? `Reminder from ${name}` : "Reminder due",
      channelLabel,
    });
  }

  if (item.kind === 43004) {
    return formatNotificationTitle({
      prefix: name ? `${name} finished a job` : "Job completed",
      channelLabel,
    });
  }

  if (item.kind === 43006) {
    return formatNotificationTitle({
      prefix: name ? `${name}: job failed` : "Job failed",
      channelLabel,
    });
  }

  if (item.kind === 43002) {
    return formatNotificationTitle({
      prefix: name ? `${name} accepted a job` : "Job accepted",
      channelLabel,
    });
  }

  if (item.kind === 43003) {
    return formatNotificationTitle({
      prefix: name ? `${name}: progress update` : "Job progress",
      channelLabel,
    });
  }

  if (item.kind === 43001) {
    return formatNotificationTitle({
      prefix: name ? `${name} requested a job` : "Job requested",
      channelLabel,
    });
  }

  if (item.kind === 1618) {
    return formatNotificationTitle({
      prefix: name ? `${name} opened a pull request` : "Pull request",
      channelLabel,
    });
  }

  if (item.kind === 1621) {
    return formatNotificationTitle({
      prefix: name ? `${name} opened an issue` : "Issue",
      channelLabel,
    });
  }

  if (item.kind === 45001) {
    return formatNotificationTitle({
      prefix: name ? `${name} posted a topic` : "Forum topic",
      channelLabel,
    });
  }

  if (item.kind === 45003) {
    return formatNotificationTitle({
      prefix: name ? `${name} replied to topic` : "Forum reply",
      channelLabel,
    });
  }

  // Category checks
  if (item.category === "mention") {
    return formatNotificationTitle({
      prefix: name ? `${name} mentioned you` : "@Mention",
      channelLabel,
    });
  }

  if (item.category === "needs_action") {
    return formatNotificationTitle({
      prefix: name ? `${name} requested action` : "Needs Action",
      channelLabel,
    });
  }

  if (item.category === "agent_activity") {
    return formatNotificationTitle({
      prefix: name ? `${name} updated` : "Agent update",
      channelLabel,
    });
  }

  if (item.category === "activity") {
    return formatNotificationTitle({
      prefix: name ? `${name} replied` : "New reply",
      channelLabel,
    });
  }

  return formatNotificationTitle({
    prefix: name || "New inbox message",
    channelLabel,
  });
}

export function notificationBody(item: FeedItem) {
  let fallback: string;
  switch (item.kind) {
    case 46010:
      fallback = "A workflow is waiting for your approval.";
      break;
    case 40007:
    case 30300:
      fallback = "A reminder is waiting for you.";
      break;
    case 43004:
      fallback = "An agent finished a job.";
      break;
    case 43006:
      fallback = "An agent job failed.";
      break;
    case 43002:
      fallback = "An agent accepted a job.";
      break;
    case 43003:
      fallback = "An agent job is in progress.";
      break;
    case 43001:
      fallback = "A new agent job was requested.";
      break;
    case 1618:
      fallback = "A pull request is waiting for your review.";
      break;
    case 1621:
      fallback = "An issue is waiting for your review.";
      break;
    case 45001:
      fallback = "A new forum topic was posted.";
      break;
    case 45003:
      fallback = "A new reply was posted to a forum topic.";
      break;
    default:
      switch (item.category) {
        case "mention":
          fallback = "You were mentioned in a conversation.";
          break;
        case "needs_action":
          fallback = "An item is waiting for your action.";
          break;
        case "agent_activity":
          fallback = "An agent posted an update.";
          break;
        case "activity":
          fallback = "New activity in your conversation.";
          break;
        default:
          fallback = "New inbox message waiting for your review.";
          break;
      }
      break;
  }
  return truncateNotificationBody(item.content, fallback);
}

export function collectHomeAlertItems(feed: HomeFeedResponse) {
  return [
    ...feed.feed.mentions,
    ...feed.feed.needsAction,
    ...feed.feed.agentActivity,
    ...feed.feed.activity,
  ];
}

export type FeedNotificationOptions = {
  mentions?: boolean;
  needsAction?: boolean;
  agentActivity?: boolean;
  activity?: boolean;
};

export function eligibleFeedNotificationItems(
  feed: HomeFeedResponse,
  options: FeedNotificationOptions,
  channels: readonly NotificationChannel[] = [],
) {
  const items: FeedItem[] = [];

  // DM notifications are handled by the real-time WebSocket hook, so we
  // exclude DM items here to avoid duplicate toasts. The backend feed emits
  // no channelType, so resolve it from the loaded channel list BEFORE
  // filtering — otherwise every DM sails through as `undefined !== "dm"`.
  if (options.mentions !== false) {
    items.push(
      ...feed.feed.mentions
        .map((item) => enrichFeedItemChannel(item, channels))
        .filter((item) => item.channelType !== "dm"),
    );
  }

  if (options.needsAction !== false) {
    items.push(
      ...feed.feed.needsAction.map((item) =>
        enrichFeedItemChannel(item, channels),
      ),
    );
  }

  if (options.agentActivity !== false) {
    items.push(
      ...feed.feed.agentActivity
        .map((item) => enrichFeedItemChannel(item, channels))
        .filter((item) => item.channelType !== "dm"),
    );
  }

  if (options.activity !== false) {
    items.push(
      ...feed.feed.activity
        .map((item) => enrichFeedItemChannel(item, channels))
        .filter((item) => item.channelType !== "dm"),
    );
  }

  return items.sort((left, right) => left.createdAt - right.createdAt);
}
