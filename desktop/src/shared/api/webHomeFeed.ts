import { getIdentity } from "@/shared/api/tauriIdentity";
import type {
  FeedItem,
  FeedItemCategory,
  GetHomeFeedInput,
  HomeFeedResponse,
  RelayEvent,
} from "@/shared/api/types";
import { webRelayQuery } from "@/shared/api/webRelayHttp";
import {
  KIND_APPROVAL_REQUEST,
  KIND_FORUM_COMMENT,
  KIND_FORUM_POST,
  KIND_GIT_ISSUE,
  KIND_GIT_PR_UPDATE,
  KIND_GIT_PULL_REQUEST,
  KIND_GIT_STATUS_CLOSED,
  KIND_GIT_STATUS_DRAFT,
  KIND_GIT_STATUS_MERGED,
  KIND_GIT_STATUS_OPEN,
  KIND_STREAM_MESSAGE,
  KIND_STREAM_MESSAGE_V2,
  KIND_TEXT_NOTE,
} from "@/shared/constants/kinds";

/** Mirror of native `get_feed` mention kinds (messages.rs). */
export const WEB_HOME_FEED_MENTION_KINDS = [
  KIND_STREAM_MESSAGE,
  KIND_STREAM_MESSAGE_V2,
  KIND_TEXT_NOTE,
  KIND_FORUM_POST,
  KIND_FORUM_COMMENT,
  KIND_GIT_PULL_REQUEST,
  KIND_GIT_PR_UPDATE,
  KIND_GIT_ISSUE,
  KIND_GIT_STATUS_OPEN,
  KIND_GIT_STATUS_MERGED,
  KIND_GIT_STATUS_CLOSED,
  KIND_GIT_STATUS_DRAFT,
] as const;

/** Mirror of native `get_feed` needs-action kinds (messages.rs). */
export const WEB_HOME_FEED_NEEDS_ACTION_KINDS = [
  KIND_APPROVAL_REQUEST,
  46011,
  46012,
] as const;

function typesWant(
  types: string | undefined,
  name: "mentions" | "needs_action",
): boolean {
  if (types === undefined) {
    return true;
  }
  return types
    .split(",")
    .map((part) => part.trim())
    .includes(name);
}

function tagValue(tags: string[][], name: string): string | null {
  return tags.find((tag) => tag[0] === name)?.[1] ?? null;
}

export type RawHomeFeedItem = {
  id: string;
  kind: number;
  pubkey: string;
  content: string;
  created_at: number;
  channel_id: string | null;
  channel_name: string;
  channel_type: string | null;
  tags: string[][];
  category: FeedItemCategory;
};

/** Native `feed_item_from_event` shape — snake_case for `fromRawFeedItem`. */
export function rawFeedItemFromEvent(
  event: RelayEvent,
  category: FeedItemCategory,
): RawHomeFeedItem {
  return {
    id: event.id,
    kind: event.kind,
    pubkey: event.pubkey,
    content: event.content,
    created_at: event.created_at,
    channel_id: tagValue(event.tags ?? [], "h"),
    channel_name: "",
    channel_type: null,
    tags: event.tags ?? [],
    category,
  };
}

export function feedItemFromRaw(item: RawHomeFeedItem): FeedItem {
  return {
    id: item.id,
    kind: item.kind,
    pubkey: item.pubkey,
    content: item.content,
    createdAt: item.created_at,
    channelId: item.channel_id,
    channelName: item.channel_name,
    channelType: item.channel_type ?? undefined,
    tags: item.tags,
    category: item.category,
  };
}

export function buildWebHomeFeedFilters(
  pubkey: string,
  input: GetHomeFeedInput = {},
): {
  mention: Record<string, unknown> | null;
  needsAction: Record<string, unknown> | null;
} {
  const cap = Math.min(input.limit ?? 50, 100);
  const mention = typesWant(input.types, "mentions")
    ? ({
        kinds: [...WEB_HOME_FEED_MENTION_KINDS],
        "#p": [pubkey],
        limit: cap,
        ...(input.since !== undefined ? { since: input.since } : {}),
      } satisfies Record<string, unknown>)
    : null;
  const needsAction = typesWant(input.types, "needs_action")
    ? ({
        kinds: [...WEB_HOME_FEED_NEEDS_ACTION_KINDS],
        "#p": [pubkey],
        limit: 20,
        ...(input.since !== undefined ? { since: input.since } : {}),
      } satisfies Record<string, unknown>)
    : null;
  return { mention, needsAction };
}

export function assembleWebHomeFeed(input: {
  mentionEvents: RelayEvent[];
  needsActionEvents: RelayEvent[];
  since?: number;
}): HomeFeedResponse {
  const mentions = input.mentionEvents.map((event) =>
    feedItemFromRaw(rawFeedItemFromEvent(event, "mention")),
  );
  const needsAction = input.needsActionEvents.map((event) =>
    feedItemFromRaw(rawFeedItemFromEvent(event, "needs_action")),
  );
  return {
    feed: {
      mentions,
      needsAction,
      activity: [],
      agentActivity: [],
    },
    meta: {
      since: input.since ?? 0,
      total: mentions.length + needsAction.length,
      generatedAt: Math.floor(Date.now() / 1_000),
    },
  };
}

/** Live-relay Home inbox: mentions + needs-action via POST /query. */
export async function webGetHomeFeed(
  input: GetHomeFeedInput = {},
): Promise<HomeFeedResponse> {
  const identity = await getIdentity();
  const filters = buildWebHomeFeedFilters(identity.pubkey, input);
  const [mentionEvents, needsActionEvents] = await Promise.all([
    filters.mention ? webRelayQuery([filters.mention]) : Promise.resolve([]),
    filters.needsAction
      ? webRelayQuery([filters.needsAction])
      : Promise.resolve([]),
  ]);
  return assembleWebHomeFeed({
    mentionEvents,
    needsActionEvents,
    since: input.since,
  });
}
