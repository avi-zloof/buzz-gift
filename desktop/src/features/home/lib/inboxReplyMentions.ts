import { messageMentionPubkeys } from "@/features/messages/lib/messageMentionPubkeys";
import {
  mentionPubkeysWithThreadAgents,
  resolveReplyRootId,
} from "@/features/messages/lib/threading";
import type { Channel, RelayEvent } from "@/shared/api/types";

/** Build outgoing mention pubkeys for an Inbox thread reply. */
export function buildInboxReplyMentionPubkeys({
  channel,
  senderPubkey,
  explicitMentionPubkeys,
  parentEventId,
  channelMessages,
  threadEvents,
  isAgentPubkey,
}: {
  channel: Channel;
  senderPubkey: string;
  explicitMentionPubkeys?: string[];
  parentEventId: string;
  channelMessages: RelayEvent[];
  threadEvents: RelayEvent[];
  isAgentPubkey: (pubkey: string) => boolean;
}): string[] {
  const events = [...channelMessages, ...threadEvents];
  const rootEventId = resolveReplyRootId(parentEventId, events);
  const withThreadAgents = mentionPubkeysWithThreadAgents(
    explicitMentionPubkeys,
    events,
    rootEventId,
    isAgentPubkey,
  );
  return messageMentionPubkeys(channel, senderPubkey, withThreadAgents);
}
