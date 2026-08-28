import { npubEncode } from "nostr-tools/nip19";

import { signWebRelayEvent } from "@/shared/api/tauriIdentity";
import type { RawChannel, OpenDmInput } from "@/shared/api/tauriChannels";
import type {
  AddChannelMembersInput,
  AddChannelMembersResult,
  ChannelMember,
  ChannelMessagesPageResponse,
  ChannelPageCursor,
  CreateChannelInput,
  PresenceLookup,
  SetChannelPurposeInput,
  SetChannelTopicInput,
  UpdateChannelInput,
  PresenceStatus,
  RelayAgent,
  RelayEvent,
  SearchMessagesInput,
  SearchMessagesResponse,
  SendChannelMessageResult,
  ThreadRepliesResponse,
  UserSearchPage,
  UsersBatchResponse,
} from "@/shared/api/types";
import {
  buildReplyTags,
  getThreadReference,
  normalizeMentionPubkeys,
} from "@/features/messages/lib/threading";
import {
  CHANNEL_TIMELINE_CONTENT_KINDS,
  KIND_DELETION,
  KIND_DM_VISIBILITY,
  KIND_REACTION,
  KIND_STREAM_MESSAGE,
  KIND_STREAM_MESSAGE_EDIT,
} from "@/shared/constants/kinds";
import { getIdentity } from "@/shared/api/tauriIdentity";
import {
  webRelayQuery,
  webRelayQueryAll,
  webRelaySubmitSignedEvent,
} from "@/shared/api/webRelayHttp";
import { channelMembersFrom39002Event } from "@/shared/api/webChannelMembersParse";

const KIND_AGENT_PROFILE = 10100;
const KIND_CHANNEL_METADATA = 39000;
const KIND_CHANNEL_MEMBERSHIP = 39002;
const KIND_DM_OPEN = 41010;
const KIND_DM_HIDE = 41012;
const KIND_CREATE_CHANNEL = 9007;
const KIND_UPDATE_CHANNEL = 9002;
const KIND_DELETE_CHANNEL = 9008;
const KIND_JOIN_CHANNEL = 9021;
const KIND_LEAVE_CHANNEL = 9022;
const KIND_ADD_MEMBER = 9000;
const KIND_REMOVE_MEMBER = 9001;
const KIND_PRESENCE = 20001;
const KIND_PROFILE = 0;

const TIMELINE_KINDS = [...CHANNEL_TIMELINE_CONTENT_KINDS];

function getTag(tags: string[][], name: string): string | null {
  return tags.find((tag) => tag[0] === name)?.[1] ?? null;
}

function appendMentionTags(
  tags: string[][],
  mentionPubkeys: string[] | undefined,
  selfPubkey: string,
) {
  for (const pubkey of normalizeMentionPubkeys(
    mentionPubkeys ?? [],
    selfPubkey,
  )) {
    tags.push(["p", pubkey]);
  }
}

function buildTopLevelMessageTags(
  channelId: string,
  mentionPubkeys: string[] | undefined,
  selfPubkey: string,
) {
  const tags: string[][] = [["h", channelId]];
  appendMentionTags(tags, mentionPubkeys, selfPubkey);
  return tags;
}

function timestampToIso(unixSeconds: number): string {
  return new Date(unixSeconds * 1_000).toISOString();
}

function channelDetailFromMetadataEvent(
  ev: RelayEvent,
  isMember: boolean,
):
  | (RawChannel & {
      created_by: string;
      created_at: string;
      updated_at: string;
      topic_set_by: string | null;
      topic_set_at: string | null;
      purpose_set_by: string | null;
      purpose_set_at: string | null;
      topic_required: boolean;
      max_members: number | null;
      nip29_group_id: string | null;
    })
  | null {
  const base = channelInfoFromMetadataEvent(ev, isMember);
  if (!base) {
    return null;
  }
  const updatedAt = timestampToIso(ev.created_at);
  return {
    ...base,
    created_by: ev.pubkey,
    created_at: updatedAt,
    updated_at: updatedAt,
    topic_set_by: null,
    topic_set_at: null,
    purpose_set_by: null,
    purpose_set_at: null,
    topic_required: false,
    max_members: null,
    nip29_group_id: null,
  };
}

function channelInfoFromMetadataEvent(
  ev: RelayEvent,
  isMember: boolean,
): RawChannel | null {
  const tags = ev.tags ?? [];
  const channelId = getTag(tags, "d");
  if (!channelId) {
    return null;
  }

  const channelType = getTag(tags, "t") ?? "stream";
  const isPrivate = tags.some((tag) => tag[0] === "private");
  const isArchived = tags.some(
    (tag) => tag[0] === "archived" && tag[1] === "true",
  );

  return {
    id: channelId,
    name: getTag(tags, "name") ?? "",
    description: getTag(tags, "about") ?? "",
    channel_type: channelType as RawChannel["channel_type"],
    visibility: isPrivate ? "private" : "open",
    topic: getTag(tags, "topic"),
    purpose: getTag(tags, "purpose"),
    member_count: 0,
    member_pubkeys: [],
    last_message_at: null,
    archived_at: isArchived ? new Date().toISOString() : null,
    participants: [],
    participant_pubkeys: [],
    is_member: isMember,
    ttl_seconds: getTag(tags, "ttl") ? Number(getTag(tags, "ttl")) : null,
    ttl_deadline: getTag(tags, "ttl_deadline"),
  };
}

export async function webGetChannels(): Promise<RawChannel[]> {
  const identity = await getIdentity();

  const memberEvents = await webRelayQueryAll({
    kinds: [KIND_CHANNEL_MEMBERSHIP],
    "#p": [identity.pubkey],
  });

  const memberChannelIds = [
    ...new Set(
      memberEvents.flatMap((ev) =>
        (ev.tags ?? []).filter((tag) => tag[0] === "d").map((tag) => tag[1]),
      ),
    ),
  ];
  const memberSet = new Set(memberChannelIds);

  const memberMetaEvents =
    memberChannelIds.length > 0
      ? await webRelayQuery([
          {
            kinds: [KIND_CHANNEL_METADATA],
            "#d": memberChannelIds,
            limit: memberChannelIds.length,
          },
        ])
      : [];

  const openMetaEvents = await webRelayQueryAll({
    kinds: [KIND_CHANNEL_METADATA],
  });

  const memberDTags = new Set(
    memberMetaEvents
      .map((ev) => getTag(ev.tags ?? [], "d"))
      .filter((id): id is string => Boolean(id)),
  );

  const channels: RawChannel[] = [];
  for (const ev of memberMetaEvents) {
    const info = channelInfoFromMetadataEvent(ev, true);
    if (info) {
      channels.push(info);
    }
  }
  for (const ev of openMetaEvents) {
    const dTag = getTag(ev.tags ?? [], "d");
    if (dTag && memberDTags.has(dTag)) {
      continue;
    }
    const info = channelInfoFromMetadataEvent(
      ev,
      dTag ? memberSet.has(dTag) : false,
    );
    if (info) {
      channels.push(info);
    }
  }

  const visibilityEvents = await webRelayQuery([
    { kinds: [KIND_DM_VISIBILITY], "#p": [identity.pubkey], limit: 1 },
  ]);
  const latestVisibility = visibilityEvents.reduce<RelayEvent | null>(
    (latest, ev) =>
      !latest || ev.created_at > latest.created_at ? ev : latest,
    null,
  );
  const hiddenDms = new Set(
    (latestVisibility?.tags ?? [])
      .filter((tag) => tag[0] === "h")
      .map((tag) => tag[1]),
  );

  return channels.filter(
    (channel) => channel.channel_type !== "dm" || !hiddenDms.has(channel.id),
  );
}

export async function webGetChannelWindowEvents(
  channelId: string,
  cursor: ChannelPageCursor | null,
  limitRows = 50,
): Promise<RelayEvent[]> {
  const cap = Math.min(limitRows, 200);
  const filter: Record<string, unknown> = {
    "#h": [channelId],
    kinds: TIMELINE_KINDS,
    limit: cap,
    top_level: true,
    include_summaries: true,
    include_aux: true,
  };
  if (cursor) {
    filter.until = cursor.createdAt;
    filter.before_id = cursor.eventId;
  }
  return webRelayQuery([filter]);
}

export async function webGetChannelMessagesBefore(
  channelId: string,
  cursor: ChannelPageCursor,
  limit?: number,
): Promise<ChannelMessagesPageResponse> {
  const cap = Math.min(limit ?? 200, 500);
  const filter: Record<string, unknown> = {
    "#h": [channelId],
    kinds: TIMELINE_KINDS,
    until: cursor.createdAt,
    before_id: cursor.eventId,
    limit: cap,
  };
  const events = await webRelayQuery([filter]);
  return {
    events,
    nextCursor:
      events.length >= cap
        ? {
            createdAt: events[events.length - 1].created_at,
            eventId: events[events.length - 1].id,
          }
        : null,
  };
}

async function resolveReplyRootId(
  parentEventId: string,
): Promise<{ rootEventId: string; depth: number }> {
  const events = await webRelayQuery([{ ids: [parentEventId], limit: 1 }]);
  const parent = events[0];
  if (!parent) {
    return { rootEventId: parentEventId, depth: 1 };
  }
  const thread = getThreadReference(parent.tags ?? []);
  const rootEventId = thread.rootId ?? parentEventId;
  const depth = thread.rootId && thread.rootId !== parentEventId ? 2 : 1;
  return { rootEventId, depth };
}

export async function webSendChannelMessage(input: {
  channelId: string;
  content: string;
  parentEventId?: string | null;
  mediaTags?: string[][] | null;
  emojiTags?: string[][] | null;
  mentionTags?: string[][] | null;
  linkPreviewTags?: string[][] | null;
  mentionPubkeys?: string[];
  kind?: number | null;
}): Promise<SendChannelMessageResult> {
  const identity = await getIdentity();
  const kind = input.kind ?? KIND_STREAM_MESSAGE;
  const extraTags = [
    ...(input.mediaTags ?? []),
    ...(input.emojiTags ?? []),
    ...(input.mentionTags ?? []),
    ...(input.linkPreviewTags ?? []),
  ];

  let tags: string[][];
  let rootEventId: string | null = null;
  let depth = 0;

  if (input.parentEventId) {
    const resolved = await resolveReplyRootId(input.parentEventId);
    rootEventId = resolved.rootEventId;
    depth = resolved.depth;
    tags = [
      ...buildReplyTags(
        input.channelId,
        identity.pubkey,
        input.parentEventId,
        resolved.rootEventId,
        input.mentionPubkeys,
      ),
      ...extraTags,
    ];
  } else {
    tags = [
      ...buildTopLevelMessageTags(
        input.channelId,
        input.mentionPubkeys,
        identity.pubkey,
      ),
      ...extraTags,
    ];
  }

  const signed = await signWebRelayEvent({
    kind,
    content: input.content.trim(),
    tags,
  });
  const result = await webRelaySubmitSignedEvent(signed);
  if (!result.accepted) {
    throw new Error(result.message || "relay rejected message");
  }

  return {
    eventId: result.event_id,
    parentEventId: input.parentEventId ?? null,
    rootEventId,
    depth,
    createdAt: signed.created_at,
  };
}

export async function webEditMessage(input: {
  channelId: string;
  eventId: string;
  content: string;
  mediaTags?: string[][] | null;
  emojiTags?: string[][] | null;
}): Promise<void> {
  const extraTags = [...(input.mediaTags ?? []), ...(input.emojiTags ?? [])];
  const signed = await signWebRelayEvent({
    kind: KIND_STREAM_MESSAGE_EDIT,
    content: input.content.trim(),
    tags: [["h", input.channelId], ["e", input.eventId], ...extraTags],
  });
  const result = await webRelaySubmitSignedEvent(signed);
  if (!result.accepted) {
    throw new Error(result.message || "relay rejected edit");
  }
}

export async function webDeleteMessage(
  channelId: string,
  eventId: string,
): Promise<void> {
  const signed = await signWebRelayEvent({
    kind: KIND_DELETION,
    content: "",
    tags: [
      ["e", eventId],
      ["h", channelId],
    ],
  });
  const result = await webRelaySubmitSignedEvent(signed);
  if (!result.accepted) {
    throw new Error(result.message || "relay rejected deletion");
  }
}

export async function webAddReaction(
  eventId: string,
  emoji: string,
  emojiUrl?: string,
): Promise<void> {
  const tags: string[][] = [["e", eventId]];
  const trimmed = emoji.trim();
  if (emojiUrl) {
    const shortcode = trimmed
      .replace(/^:+/, "")
      .replace(/:+$/, "")
      .toLowerCase();
    tags.push(["emoji", shortcode, emojiUrl]);
  }
  const signed = await signWebRelayEvent({
    kind: KIND_REACTION,
    content: trimmed,
    tags,
  });
  const result = await webRelaySubmitSignedEvent(signed);
  if (!result.accepted) {
    throw new Error(result.message || "relay rejected reaction");
  }
}

export async function webRemoveReaction(
  eventId: string,
  emoji: string,
): Promise<void> {
  const identity = await getIdentity();
  const reactions = await webRelayQuery([
    {
      kinds: [KIND_REACTION],
      "#e": [eventId],
      authors: [identity.pubkey],
    },
  ]);
  const trimmed = emoji.trim();
  const reaction = reactions.find((ev) => ev.content.trim() === trimmed);
  if (!reaction) {
    throw new Error("could not find your reaction event for this emoji");
  }

  const signed = await signWebRelayEvent({
    kind: KIND_DELETION,
    content: "",
    tags: [["e", reaction.id]],
  });
  const result = await webRelaySubmitSignedEvent(signed);
  if (!result.accepted) {
    throw new Error(result.message || "relay rejected reaction removal");
  }
}

export async function webSearchMessages(
  input: SearchMessagesInput,
): Promise<SearchMessagesResponse> {
  const limit = input.limit ?? 20;
  const filter: Record<string, unknown> = {
    kinds: [9, 40002, 45001, 45003],
    search: input.q,
    limit,
  };
  if (input.channelId) {
    filter["#h"] = [input.channelId];
  }
  if (input.authors?.length) {
    filter.authors = input.authors;
  }
  if (input.since != null) {
    filter.since = input.since;
  }
  if (input.until != null) {
    filter.until = input.until;
  }
  const events = await webRelayQuery([filter]);
  return {
    hits: events.map((ev) => ({
      eventId: ev.id,
      content: ev.content,
      kind: ev.kind,
      pubkey: ev.pubkey,
      channelId: getTag(ev.tags ?? [], "h"),
      channelName: null,
      createdAt: ev.created_at,
      score: 1,
    })),
    found: events.length,
  };
}

export async function webGetThreadReplies(
  rootEventId: string,
  channelId?: string | null,
  options?: {
    limit?: number;
    depthLimit?: number;
    cursor?: ChannelPageCursor | null;
  },
): Promise<ThreadRepliesResponse> {
  const cap = Math.min(options?.limit ?? 200, 500);
  const filter: Record<string, unknown> = {
    "#e": [rootEventId],
    depth_limit: options?.depthLimit ?? 64,
    kinds: TIMELINE_KINDS,
    limit: cap,
  };
  if (channelId) {
    filter["#h"] = [channelId];
  }
  if (options?.cursor) {
    filter.thread_cursor = options.cursor.createdAt;
    filter.thread_cursor_id = options.cursor.eventId;
  }
  const events = await webRelayQuery([filter]);
  return {
    events,
    nextCursor:
      events.length >= cap
        ? {
            createdAt: events[events.length - 1].created_at,
            eventId: events[events.length - 1].id,
          }
        : null,
  };
}

export async function webGetEventById(eventId: string): Promise<RelayEvent> {
  const events = await webRelayQuery([{ ids: [eventId], limit: 1 }]);
  const event = events[0];
  if (!event) {
    throw new Error("event not found");
  }
  return event;
}

export async function webGetPresence(
  pubkeys: string[],
): Promise<PresenceLookup> {
  if (pubkeys.length === 0) {
    return {};
  }

  const events = await webRelayQuery([
    { kinds: [KIND_PRESENCE], authors: pubkeys },
  ]).catch(() => [] as RelayEvent[]);

  const latest = new Map<string, { ts: number; status: PresenceStatus }>();
  for (const ev of events) {
    const pk = (ev.tags ?? []).find((tag) => tag[0] === "p")?.[1] ?? ev.pubkey;
    const normalized = pk.toLowerCase();
    const status = ev.content.trim();
    if (status !== "online" && status !== "away" && status !== "offline") {
      continue;
    }
    const prev = latest.get(normalized);
    if (!prev || ev.created_at > prev.ts) {
      latest.set(normalized, { ts: ev.created_at, status });
    }
  }

  return Object.fromEntries(
    [...latest.entries()].map(([pubkey, entry]) => [pubkey, entry.status]),
  );
}

function parseAgentProfileEvent(ev: RelayEvent): RelayAgent | null {
  let parsed: Record<string, unknown>;
  try {
    parsed = JSON.parse(ev.content ?? "{}") as Record<string, unknown>;
  } catch {
    parsed = {};
  }

  const pubkey = ev.pubkey;
  let npub = pubkey;
  try {
    npub = npubEncode(pubkey);
  } catch {
    // keep hex fallback
  }

  const displayName =
    typeof parsed.display_name === "string" && parsed.display_name.trim()
      ? parsed.display_name
      : null;
  const name =
    typeof parsed.name === "string" && parsed.name.trim()
      ? parsed.name
      : (displayName ?? npub);
  const agentType =
    typeof parsed.agent_type === "string" ? parsed.agent_type : "agent";
  const channels = Array.isArray(parsed.channels)
    ? parsed.channels.filter((v): v is string => typeof v === "string")
    : [];
  const channelIds = Array.isArray(parsed.channel_ids)
    ? parsed.channel_ids.filter((v): v is string => typeof v === "string")
    : [];
  const capabilities = Array.isArray(parsed.capabilities)
    ? parsed.capabilities.filter((v): v is string => typeof v === "string")
    : [];
  const status =
    parsed.status === "online" ||
    parsed.status === "offline" ||
    parsed.status === "away"
      ? parsed.status
      : "offline";
  const respondTo =
    parsed.respond_to === "anyone" ||
    parsed.respond_to === "allowlist" ||
    parsed.respond_to === "owner-only"
      ? parsed.respond_to
      : null;
  const respondToAllowlist = Array.isArray(parsed.respond_to_allowlist)
    ? parsed.respond_to_allowlist.filter(
        (v): v is string => typeof v === "string",
      )
    : [];
  const rawAppUrl =
    (typeof parsed.app_url === "string" && parsed.app_url.trim()) ||
    (typeof parsed.public_url === "string" && parsed.public_url.trim()) ||
    null;

  return {
    pubkey,
    ownerPubkey: null,
    name,
    agentType,
    channels,
    channelIds,
    capabilities,
    status,
    respondTo,
    respondToAllowlist,
    appUrl: rawAppUrl,
  };
}

export async function webListRelayAgents(): Promise<RelayAgent[]> {
  const events = await webRelayQuery([{ kinds: [KIND_AGENT_PROFILE] }]);
  return events
    .map(parseAgentProfileEvent)
    .filter((agent): agent is RelayAgent => agent !== null);
}

export async function webOpenDm(input: OpenDmInput): Promise<RawChannel> {
  const identity = await getIdentity();
  const normalized = [
    ...new Set(input.pubkeys.map((pk) => pk.toLowerCase()).filter(Boolean)),
  ].filter((pk) => pk !== identity.pubkey.toLowerCase());

  if (normalized.length === 0) {
    throw new Error("Select at least one person to start a DM.");
  }

  const tags = normalized.map((pk) => ["p", pk]);
  const signed = await signWebRelayEvent({
    kind: KIND_DM_OPEN,
    content: "",
    tags,
  });
  const result = await webRelaySubmitSignedEvent(signed);
  if (!result.accepted) {
    throw new Error(result.message || "relay rejected DM open");
  }

  let channelId = "";
  try {
    const payload = JSON.parse(
      result.message.replace(/^response:/, "") || "{}",
    ) as { channel_id?: string };
    channelId = payload.channel_id ?? "";
  } catch {
    channelId = "";
  }
  if (!channelId) {
    throw new Error("relay did not return a DM channel id");
  }

  const metaEvents = await webRelayQuery([
    { kinds: [KIND_CHANNEL_METADATA], "#d": [channelId], limit: 1 },
  ]);
  const ev = metaEvents[0];
  if (ev) {
    const info = channelInfoFromMetadataEvent(ev, true);
    if (info) {
      return info;
    }
  }

  return {
    id: channelId,
    name: "DM",
    channel_type: "dm",
    visibility: "private",
    description: "",
    topic: null,
    purpose: null,
    member_count: normalized.length + 1,
    member_pubkeys: [identity.pubkey, ...normalized],
    last_message_at: null,
    archived_at: null,
    participants: [],
    participant_pubkeys: [],
    is_member: true,
    ttl_seconds: null,
    ttl_deadline: null,
  };
}

export async function webGetProfile() {
  const identity = await getIdentity();
  const events = await webRelayQuery([
    { kinds: [KIND_PROFILE], authors: [identity.pubkey], limit: 1 },
  ]);
  if (events.length === 0) {
    return {
      pubkey: identity.pubkey,
      displayName: identity.displayName,
      avatarUrl: null,
      about: null,
      nip05Handle: null,
      ownerPubkey: null,
      hasProfileEvent: false,
    };
  }
  const content = JSON.parse(events[0].content ?? "{}") as Record<
    string,
    unknown
  >;
  return {
    pubkey: identity.pubkey,
    displayName:
      (typeof content.display_name === "string"
        ? content.display_name
        : typeof content.name === "string"
          ? content.name
          : identity.displayName) ?? identity.displayName,
    avatarUrl: typeof content.picture === "string" ? content.picture : null,
    about: typeof content.about === "string" ? content.about : null,
    nip05Handle: typeof content.nip05 === "string" ? content.nip05 : null,
    ownerPubkey: null,
    hasProfileEvent: true,
  };
}

export async function webUpdateProfile(input: {
  displayName?: string;
  avatarUrl?: string;
  about?: string;
}) {
  const existing = await webGetProfile();
  const content = {
    display_name: input.displayName ?? existing.displayName ?? "",
    name: input.displayName ?? existing.displayName ?? "",
    picture: input.avatarUrl ?? existing.avatarUrl ?? "",
    about: input.about ?? existing.about ?? "",
  };
  const signed = await signWebRelayEvent({
    kind: KIND_PROFILE,
    content: JSON.stringify(content),
    tags: [],
  });
  const result = await webRelaySubmitSignedEvent(signed);
  if (!result.accepted) {
    throw new Error(result.message || "relay rejected profile update");
  }
  return webGetProfile();
}

export async function webGetUserProfile(pubkey: string) {
  const events = await webRelayQuery([
    { kinds: [KIND_PROFILE], authors: [pubkey], limit: 1 },
  ]);
  if (events.length === 0) {
    return {
      pubkey,
      displayName: null,
      avatarUrl: null,
      about: null,
      nip05Handle: null,
      ownerPubkey: null,
      hasProfileEvent: false,
    };
  }
  const content = JSON.parse(events[0].content ?? "{}") as Record<
    string,
    unknown
  >;
  const authTag = events[0].tags?.find((tag) => tag[0] === "auth");
  const ownerPubkey = authTag?.[1] ?? null;
  return {
    pubkey,
    displayName:
      (typeof content.display_name === "string"
        ? content.display_name
        : typeof content.name === "string"
          ? content.name
          : null) ?? null,
    avatarUrl: typeof content.picture === "string" ? content.picture : null,
    about: typeof content.about === "string" ? content.about : null,
    nip05Handle: typeof content.nip05 === "string" ? content.nip05 : null,
    ownerPubkey,
    hasProfileEvent: true,
  };
}

function profileSummaryFromEvent(ev: RelayEvent) {
  const content = JSON.parse(ev.content ?? "{}") as Record<string, unknown>;
  const tags = ev.tags ?? [];
  const authTag = tags.find((tag) => tag[0] === "auth");
  const ownerPubkey = authTag?.[1] ?? null;
  const isAgent = Boolean(authTag);
  return {
    displayName:
      (typeof content.display_name === "string"
        ? content.display_name
        : typeof content.name === "string"
          ? content.name
          : null) ?? null,
    name: typeof content.name === "string" ? content.name : null,
    avatarUrl: typeof content.picture === "string" ? content.picture : null,
    nip05Handle: typeof content.nip05 === "string" ? content.nip05 : null,
    ownerPubkey,
    isAgent,
  };
}

export async function webGetUsersBatch(
  pubkeys: string[],
): Promise<UsersBatchResponse> {
  if (pubkeys.length === 0) {
    return { profiles: {}, missing: [] };
  }
  const events = await webRelayQuery([
    { kinds: [KIND_PROFILE], authors: pubkeys, limit: pubkeys.length },
  ]);
  const profiles: UsersBatchResponse["profiles"] = {};
  const found = new Set<string>();
  for (const ev of events) {
    const pk = ev.pubkey.toLowerCase();
    found.add(pk);
    profiles[pk] = profileSummaryFromEvent(ev);
  }
  const missing = pubkeys.filter((pk) => !found.has(pk.toLowerCase()));
  return { profiles, missing };
}

export async function webSearchUsers(
  query: string,
  limit = 8,
  cursor?: string | null,
): Promise<UserSearchPage> {
  const page = Math.max(Number(cursor ?? 1) || 1, 1);
  const normalizedQuery = query.trim();
  const filter: Record<string, unknown> =
    normalizedQuery.length === 0
      ? { kinds: [KIND_PROFILE], limit, page }
      : { kinds: [KIND_PROFILE], search: query, limit, page };
  const events = await webRelayQuery([filter]);
  const users = events.map((ev) => ({
    pubkey: ev.pubkey,
    ...profileSummaryFromEvent(ev),
  }));
  return {
    users,
    nextCursor: events.length >= limit ? String(page + 1) : null,
  };
}

export async function webGetChannelMembers(
  channelId: string,
): Promise<ChannelMember[]> {
  const events = await webRelayQuery([
    { kinds: [KIND_CHANNEL_MEMBERSHIP], "#d": [channelId], limit: 1 },
  ]);
  const ev = events[0];
  if (!ev) {
    throw new Error("channel members not found");
  }

  const members = channelMembersFrom39002Event(ev);
  if (members.length === 0) {
    return members;
  }

  const batch = await webGetUsersBatch(members.map((member) => member.pubkey));
  for (const member of members) {
    const profile = batch.profiles[member.pubkey.toLowerCase()];
    if (!profile) {
      continue;
    }
    if (!member.displayName) {
      member.displayName = profile.displayName ?? profile.name ?? null;
    }
    member.isAgent = member.isAgent || profile.isAgent === true;
  }

  return members;
}

export async function webAddChannelMembers(
  input: AddChannelMembersInput,
): Promise<AddChannelMembersResult> {
  const added: string[] = [];
  const errors: AddChannelMembersResult["errors"] = [];

  for (const pubkey of input.pubkeys) {
    const tags: string[][] = [
      ["h", input.channelId],
      ["p", pubkey.toLowerCase()],
    ];
    if (input.role && input.role !== "member") {
      tags.push(["role", input.role]);
    }

    try {
      const signed = await signWebRelayEvent({
        kind: KIND_ADD_MEMBER,
        content: "",
        tags,
      });
      const result = await webRelaySubmitSignedEvent(signed);
      if (result.accepted) {
        added.push(pubkey);
      } else {
        errors.push({
          pubkey,
          error: result.message || "relay rejected add member",
        });
      }
    } catch (error) {
      errors.push({
        pubkey,
        error: error instanceof Error ? error.message : String(error),
      });
    }
  }

  return { added, errors };
}

export async function webRemoveChannelMember(
  channelId: string,
  pubkey: string,
): Promise<void> {
  const signed = await signWebRelayEvent({
    kind: KIND_REMOVE_MEMBER,
    content: "",
    tags: [
      ["h", channelId],
      ["p", pubkey.toLowerCase()],
    ],
  });
  const result = await webRelaySubmitSignedEvent(signed);
  if (!result.accepted) {
    throw new Error(result.message || "relay rejected remove member");
  }
}

export async function webChangeChannelMemberRole(
  channelId: string,
  pubkey: string,
  role: string,
): Promise<void> {
  const tags: string[][] = [
    ["h", channelId],
    ["p", pubkey.toLowerCase()],
    ["role", role],
  ];
  const signed = await signWebRelayEvent({
    kind: KIND_ADD_MEMBER,
    content: "",
    tags,
  });
  const result = await webRelaySubmitSignedEvent(signed);
  if (!result.accepted) {
    throw new Error(result.message || "relay rejected role change");
  }
}

export async function webLeaveChannel(channelId: string): Promise<void> {
  const signed = await signWebRelayEvent({
    kind: KIND_LEAVE_CHANNEL,
    content: "",
    tags: [["h", channelId]],
  });
  const result = await webRelaySubmitSignedEvent(signed);
  if (!result.accepted) {
    throw new Error(result.message || "relay rejected leave");
  }
}

export async function webCreateChannel(
  input: CreateChannelInput,
): Promise<RawChannel> {
  const channelId = crypto.randomUUID();
  const tags: string[][] = [
    ["h", channelId],
    ["name", input.name],
    ["visibility", input.visibility],
    ["channel_type", input.channelType],
  ];
  if (input.description) {
    tags.push(["about", input.description]);
  }
  if (typeof input.ttlSeconds === "number") {
    tags.push(["ttl", String(input.ttlSeconds)]);
  }

  const signed = await signWebRelayEvent({
    kind: KIND_CREATE_CHANNEL,
    content: "",
    tags,
  });
  const result = await webRelaySubmitSignedEvent(signed);
  if (!result.accepted) {
    throw new Error(result.message || "relay rejected channel create");
  }

  const metaEvents = await webRelayQuery([
    { kinds: [KIND_CHANNEL_METADATA], "#d": [channelId], limit: 1 },
  ]);
  const ev = metaEvents[0];
  if (!ev) {
    throw new Error(`Channel "${input.name}" not found after creation`);
  }
  const info = channelInfoFromMetadataEvent(ev, true);
  if (!info) {
    throw new Error(`Channel "${input.name}" metadata could not be parsed`);
  }
  return info;
}

export async function webEnsureStarterChannels(): Promise<RawChannel[]> {
  const channels = await webGetChannels();
  const starters = channels.filter(
    (channel) =>
      channel.channel_type === "stream" &&
      channel.visibility === "open" &&
      !channel.archived_at &&
      (channel.name === "general" ||
        channel.name === "welcome-everyone" ||
        channel.name === "Welcome"),
  );
  if (starters.length === 0) {
    throw new Error("starter channels not available on this relay");
  }
  return starters;
}

export async function webHideDm(channelId: string): Promise<void> {
  const signed = await signWebRelayEvent({
    kind: KIND_DM_HIDE,
    content: "",
    tags: [["h", channelId]],
  });
  const result = await webRelaySubmitSignedEvent(signed);
  if (!result.accepted) {
    throw new Error(result.message || "relay rejected DM hide");
  }
}

export async function webJoinChannel(channelId: string): Promise<void> {
  const signed = await signWebRelayEvent({
    kind: KIND_JOIN_CHANNEL,
    content: "",
    tags: [["h", channelId]],
  });
  const result = await webRelaySubmitSignedEvent(signed);
  if (!result.accepted) {
    throw new Error(result.message || "relay rejected join");
  }
}

async function submitChannelAdminEvent(tags: string[][]): Promise<void> {
  const signed = await signWebRelayEvent({
    kind: KIND_UPDATE_CHANNEL,
    content: "",
    tags,
  });
  const result = await webRelaySubmitSignedEvent(signed);
  if (!result.accepted) {
    throw new Error(result.message || "relay rejected channel update");
  }
}

export async function webGetChannelDetails(channelId: string): Promise<
  RawChannel & {
    created_by: string;
    created_at: string;
    updated_at: string;
    topic_set_by: string | null;
    topic_set_at: string | null;
    purpose_set_by: string | null;
    purpose_set_at: string | null;
    topic_required: boolean;
    max_members: number | null;
    nip29_group_id: string | null;
  }
> {
  const events = await webRelayQuery([
    { kinds: [KIND_CHANNEL_METADATA], "#d": [channelId], limit: 1 },
  ]);
  const ev = events[0];
  if (!ev) {
    throw new Error("channel not found");
  }
  const detail = channelDetailFromMetadataEvent(ev, true);
  if (!detail) {
    throw new Error("channel metadata could not be parsed");
  }
  return detail;
}

export async function webUpdateChannel(
  input: UpdateChannelInput,
): Promise<Awaited<ReturnType<typeof webGetChannelDetails>>> {
  const tags: string[][] = [["h", input.channelId]];
  if (input.name !== undefined) {
    tags.push(["name", input.name]);
  }
  if (input.description !== undefined) {
    tags.push(["about", input.description]);
  }
  if (input.visibility !== undefined) {
    tags.push(["visibility", input.visibility]);
  }
  if (input.ttlSeconds !== undefined) {
    tags.push(
      input.ttlSeconds === null
        ? ["ttl", ""]
        : ["ttl", String(input.ttlSeconds)],
    );
  }
  await submitChannelAdminEvent(tags);
  return webGetChannelDetails(input.channelId);
}

export async function webSetChannelTopic(
  input: SetChannelTopicInput,
): Promise<void> {
  await submitChannelAdminEvent([
    ["h", input.channelId],
    ["topic", input.topic],
  ]);
}

export async function webSetChannelPurpose(
  input: SetChannelPurposeInput,
): Promise<void> {
  await submitChannelAdminEvent([
    ["h", input.channelId],
    ["purpose", input.purpose],
  ]);
}

export async function webArchiveChannel(channelId: string): Promise<void> {
  await submitChannelAdminEvent([
    ["h", channelId],
    ["archived", "true"],
  ]);
}

export async function webUnarchiveChannel(channelId: string): Promise<void> {
  await submitChannelAdminEvent([
    ["h", channelId],
    ["archived", "false"],
  ]);
}

export async function webDeleteChannel(channelId: string): Promise<void> {
  const signed = await signWebRelayEvent({
    kind: KIND_DELETE_CHANNEL,
    content: "",
    tags: [["h", channelId]],
  });
  const result = await webRelaySubmitSignedEvent(signed);
  if (!result.accepted) {
    throw new Error(result.message || "relay rejected channel delete");
  }
}

const KIND_CHANNEL_CANVAS = 40100;
const KIND_CHANNEL_WEBSITES = 40150;

export async function webGetCanvas(channelId: string): Promise<{
  content: string;
  updated_at: number | null;
  author: string | null;
}> {
  const events = await webRelayQuery([
    { kinds: [KIND_CHANNEL_CANVAS], "#h": [channelId], limit: 1 },
  ]);
  const event = events[0];
  if (!event) {
    return { content: "", updated_at: null, author: null };
  }
  return {
    content: event.content ?? "",
    updated_at: event.created_at ?? null,
    author: event.pubkey ?? null,
  };
}

export async function webSetCanvas(input: {
  channelId: string;
  content: string;
}): Promise<{ ok: boolean; event_id: string }> {
  const signed = await signWebRelayEvent({
    kind: KIND_CHANNEL_CANVAS,
    content: input.content,
    tags: [["h", input.channelId]],
  });
  const result = await webRelaySubmitSignedEvent(signed);
  if (!result.accepted) {
    throw new Error(result.message || "relay rejected canvas update");
  }
  return { ok: true, event_id: result.event_id };
}

export async function webGetChannelWebsites(channelId: string): Promise<{
  content: string;
  updated_at: number | null;
  author: string | null;
}> {
  const events = await webRelayQuery([
    { kinds: [KIND_CHANNEL_WEBSITES], "#h": [channelId], limit: 1 },
  ]);
  const event = events[0];
  if (!event) {
    return { content: "", updated_at: null, author: null };
  }
  return {
    content: event.content ?? "",
    updated_at: event.created_at ?? null,
    author: event.pubkey ?? null,
  };
}

export async function webSetChannelWebsites(input: {
  channelId: string;
  content: string;
}): Promise<{ ok: boolean; event_id: string }> {
  const signed = await signWebRelayEvent({
    kind: KIND_CHANNEL_WEBSITES,
    content: input.content,
    tags: [["h", input.channelId]],
  });
  const result = await webRelaySubmitSignedEvent(signed);
  if (!result.accepted) {
    throw new Error(result.message || "relay rejected channel websites update");
  }
  return { ok: true, event_id: result.event_id };
}
