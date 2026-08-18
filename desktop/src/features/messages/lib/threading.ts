import type { RelayEvent } from "@/shared/api/types";

export type ThreadReference = {
  parentId: string | null;
  rootId: string | null;
};

function getEventTags(tags: string[][]) {
  return tags.filter((tag) => tag[0] === "e" && typeof tag[1] === "string");
}

export function getChannelIdFromTags(tags: string[][]) {
  return tags.find((tag) => tag[0] === "h")?.[1] ?? null;
}

export function isBroadcastReply(tags: string[][]): boolean {
  return tags.some((tag) => tag[0] === "broadcast" && tag[1] === "1");
}

export function isAgentRelayEvent(event: RelayEvent): boolean {
  return event.tags?.some((tag) => tag[0] === "auth") ?? false;
}

export function isThreadReply(tags: string[][]): boolean {
  const ref = getThreadReference(tags);
  return ref.parentId !== null && !isBroadcastReply(tags);
}

export function getThreadReference(tags: string[][]): ThreadReference {
  const eventTags = getEventTags(tags);

  if (eventTags.length === 0) {
    return {
      parentId: null,
      rootId: null,
    };
  }

  const rootTag = eventTags.find((tag) => tag[3] === "root");
  const replyTag =
    [...eventTags].reverse().find((tag) => tag[3] === "reply") ?? null;

  if (!replyTag) {
    return {
      parentId: null,
      rootId: null,
    };
  }

  const parentId = replyTag[1] ?? null;

  return {
    parentId,
    rootId: rootTag?.[1] ?? parentId,
  };
}

/**
 * Best-effort client-side normalization of mention pubkeys: lowercase, deduplicate, skip self.
 * The relay performs authoritative validation (hex format, 64-char length, cap of 50)
 * on top of the same normalization — this helper keeps optimistic UI tags consistent.
 */
export function normalizeMentionPubkeys(
  mentionPubkeys: string[],
  selfPubkey: string,
): string[] {
  const selfLower = selfPubkey.toLowerCase();
  const seen = new Set<string>([selfLower]);
  const result: string[] = [];
  for (const pk of mentionPubkeys) {
    const lower = pk.toLowerCase();
    if (seen.has(lower)) {
      continue;
    }
    seen.add(lower);
    result.push(lower);
  }
  return result;
}

/**
 * Mentions an edit *newly adds*, relative to the original message body.
 *
 * The composer resolves both bodies to pubkey lists with the same
 * channel-roster resolver the send path uses, then hands them here. We
 * normalize the edited body's set (lowercase / dedup / drop self) and keep
 * only pubkeys that were not already present in the original body — compared
 * case-insensitively so a case-only difference is never treated as "new".
 *
 * A typo-fix edit that leaves the mention set unchanged yields `[]`, so the
 * edit event carries no `p` tags and re-wakes nobody. Only genuinely new
 * mentions get notified.
 */
export function diffAddedMentionPubkeys(
  originalPubkeys: string[],
  editedPubkeys: string[],
  selfPubkey: string,
): string[] {
  const original = new Set(originalPubkeys.map((pk) => pk.toLowerCase()));
  return normalizeMentionPubkeys(editedPubkeys, selfPubkey).filter(
    (pubkey) => !original.has(pubkey),
  );
}

export function buildReplyTags(
  channelId: string,
  authorPubkey: string,
  parentEventId: string,
  rootEventId: string,
  mentionPubkeys: string[] = [],
) {
  const tags: string[][] = [
    ["p", authorPubkey],
    ["h", channelId],
  ];

  // Add p-tags for mentioned users so mention-filtered subscriptions
  // (e.g. ACP agent harness) receive the reply event.
  // Best-effort normalization — relay performs authoritative validation.
  for (const pubkey of normalizeMentionPubkeys(mentionPubkeys, authorPubkey)) {
    tags.push(["p", pubkey]);
  }

  if (parentEventId === rootEventId) {
    tags.push(["e", rootEventId, "", "reply"]);
    return tags;
  }

  tags.push(["e", rootEventId, "", "root"]);
  tags.push(["e", parentEventId, "", "reply"]);
  return tags;
}

export function buildThreadReferenceTags(
  channelId: string,
  parentEventId: string | null,
  rootEventId: string | null,
) {
  const tags: string[][] = [["h", channelId]];

  if (!parentEventId) {
    return tags;
  }

  if (!rootEventId || parentEventId === rootEventId) {
    tags.push(["e", parentEventId, "", "reply"]);
    return tags;
  }

  tags.push(["e", rootEventId, "", "root"]);
  tags.push(["e", parentEventId, "", "reply"]);
  return tags;
}

export function resolveReplyRootId(
  parentEventId: string,
  events: RelayEvent[],
) {
  const parent = events.find((event) => event.id === parentEventId);
  if (!parent) {
    return parentEventId;
  }

  const thread = getThreadReference(parent.tags);
  return thread.rootId ?? parent.id;
}

function eventBelongsToThread(event: RelayEvent, rootEventId: string): boolean {
  if (event.id === rootEventId) {
    return true;
  }
  const ref = getThreadReference(event.tags);
  return ref.rootId === rootEventId || ref.parentId === rootEventId;
}

/**
 * Agent pubkeys that already participate in a thread — authors of thread
 * messages who are agents (via isAgentPubkey or an `auth` relay event tag),
 * and agent pubkeys already p-tagged in that thread.
 *
 * Used so a reply without a visible `@` still p-tags those agents and wakes
 * mention-filtered subscriptions (ACP). Does not include humans.
 */
export function collectParticipatingAgentPubkeys(
  events: RelayEvent[],
  rootEventId: string,
  isAgentPubkey: (pubkey: string) => boolean,
): string[] {
  if (!rootEventId) {
    return [];
  }

  const threadEvents = events.filter((event) =>
    eventBelongsToThread(event, rootEventId),
  );

  const knownAgentPubkeys = new Set<string>();

  for (const event of threadEvents) {
    if (isAgentRelayEvent(event)) {
      const normalized = event.pubkey?.trim().toLowerCase();
      if (normalized) {
        knownAgentPubkeys.add(normalized);
      }
    } else if (event.pubkey) {
      const normalized = event.pubkey.trim().toLowerCase();
      if (
        normalized &&
        (isAgentPubkey(normalized) || isAgentPubkey(event.pubkey))
      ) {
        knownAgentPubkeys.add(normalized);
      }
    }

    for (const tag of event.tags ?? []) {
      if (tag[0] === "p" && tag[1]) {
        const normalized = tag[1].trim().toLowerCase();
        if (
          normalized &&
          (isAgentPubkey(normalized) || isAgentPubkey(tag[1]))
        ) {
          knownAgentPubkeys.add(normalized);
        }
      }
    }
  }

  const seen = new Set<string>();
  const result: string[] = [];

  const addIfAgent = (pubkey: string | undefined, isAuthAgent = false) => {
    if (!pubkey) {
      return;
    }
    const normalized = pubkey.trim().toLowerCase();
    if (!normalized || seen.has(normalized)) {
      return;
    }
    if (
      !isAuthAgent &&
      !knownAgentPubkeys.has(normalized) &&
      !isAgentPubkey(normalized) &&
      !isAgentPubkey(pubkey)
    ) {
      return;
    }
    seen.add(normalized);
    result.push(normalized);
  };

  for (const event of threadEvents) {
    addIfAgent(event.pubkey, isAgentRelayEvent(event));
    for (const tag of event.tags ?? []) {
      if (tag[0] === "p") {
        addIfAgent(tag[1]);
      }
    }
  }

  return result;
}

/**
 * Merge explicit `@` mentions with agent pubkeys already participating in a
 * thread so replies wake mention-filtered agent subscriptions without a
 * visible `@`.
 */
export function mentionPubkeysWithThreadAgents(
  mentionPubkeys: string[] | undefined,
  events: RelayEvent[],
  rootEventId: string,
  isAgentPubkey: (pubkey: string) => boolean,
): string[] {
  const participating = collectParticipatingAgentPubkeys(
    events,
    rootEventId,
    isAgentPubkey,
  );
  if (participating.length === 0) {
    return mentionPubkeys ?? [];
  }
  return [...(mentionPubkeys ?? []), ...participating];
}
