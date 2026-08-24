import {
  registerAgentAppTunnel,
  type TunnelRegisterResult,
} from "./atlasTunnelClient";

export type { TunnelRegisterResult };

/**
 * Ask Atlas to map an intranet hostname to the owner's local loopback origin.
 * Requires NIP-98 auth binding `ownerPubkey` to the Desktop identity.
 */
export async function requestTunnelHostnameRegistration(input: {
  ownerPubkey: string;
  agentName: string;
  localUrl: string;
}): Promise<TunnelRegisterResult> {
  return registerAgentAppTunnel(input);
}
