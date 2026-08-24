import { AGENT_APP_INTRANET_SUFFIX } from "./agentApp";

/** First 8 hex chars of a Nostr pubkey (lowercase, non-hex stripped). */
export function ownerPubkeyPrefix8(ownerPubkey: string): string {
  const hex = ownerPubkey.replace(/[^0-9a-fA-F]/g, "").toLowerCase();
  if (hex.length < 8) {
    throw new Error("owner pubkey must contain at least 8 hex characters");
  }
  return hex.slice(0, 8);
}

function slugFromAgentName(name: string): string {
  const slug = name
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 48);
  return slug || "agent-app";
}

/**
 * Collision-safe intranet hostname for an agent App tab.
 * Shape: `buzz-app-{slug}-{owner8}.aviz.co.il`
 */
export function intendedAgentAppHostname(
  agentName: string,
  ownerPubkey: string,
): string {
  const owner8 = ownerPubkeyPrefix8(ownerPubkey);
  return `https://buzz-app-${slugFromAgentName(agentName)}-${owner8}${AGENT_APP_INTRANET_SUFFIX}`;
}
