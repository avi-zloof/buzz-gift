import type { Channel, ManagedAgent } from "@/shared/api/types";

import { isTrustedAgentProvisioner } from "./lib/trustedAgentProvisioner";

function senderSharesOriginChannel(
  originChannel:
    | Pick<Channel, "id" | "isMember" | "memberPubkeys">
    | undefined,
  normalizedAgentPubkey: string,
): boolean {
  return (
    originChannel?.isMember === true &&
    originChannel.memberPubkeys.some(
      (pubkey) => pubkey.toLowerCase() === normalizedAgentPubkey,
    )
  );
}

/**
 * Defers the trust decision until both ownership and channel membership have
 * initialized. A draft may open only when its owned sender and the owner share
 * the claimed originating channel.
 *
 * Trusted provisioners (e.g. Eitan-Builder) may draft local agents for the
 * channel owner even when they are not managed on this machine — they only
 * need to be channel members so the owner can verify origin.
 */
export function classifyAgentManagementOrigin(
  agents: readonly Pick<ManagedAgent, "pubkey">[] | undefined,
  channels:
    | readonly Pick<Channel, "id" | "isMember" | "memberPubkeys">[]
    | undefined,
  agentPubkey: string,
  channelId: string,
): "buffer" | "accept" | "reject" {
  if (agents === undefined || channels === undefined) return "buffer";
  const normalizedAgentPubkey = agentPubkey.toLowerCase();
  const originChannel = channels.find((channel) => channel.id === channelId);
  if (!senderSharesOriginChannel(originChannel, normalizedAgentPubkey)) {
    return "reject";
  }
  if (isTrustedAgentProvisioner(agentPubkey)) {
    return "accept";
  }
  const isOwnedAgent = agents.some(
    (agent) => agent.pubkey.toLowerCase() === normalizedAgentPubkey,
  );
  return isOwnedAgent ? "accept" : "reject";
}
