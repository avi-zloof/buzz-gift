/** Eitan-Builder on buzz2 — may draft local agents for channel owners. */
export const EITAN_BUILDER_PUBKEY =
  "70e4fe10c01b7b504b48bd605002d12ae38348bf919687bce73aa0f6c40835df";

export const TRUSTED_AGENT_PROVISIONER_PUBKEYS = [
  EITAN_BUILDER_PUBKEY,
] as const;

export function isTrustedAgentProvisioner(
  pubkey: string | null | undefined,
): boolean {
  if (!pubkey) return false;
  const normalized = pubkey.trim().toLowerCase();
  return TRUSTED_AGENT_PROVISIONER_PUBKEYS.some(
    (trusted) => trusted.toLowerCase() === normalized,
  );
}
