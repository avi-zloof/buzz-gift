import {
  AGENT_APP_INTRANET_SUFFIX,
  isLoopbackAgentAppUrl,
  isPolicyAgentAppUrl,
  isPublicAgentAppUrl,
} from "./agentApp";
import { intendedAgentAppHostname } from "./agentAppHostname";

export {
  intendedAgentAppHostname,
  ownerPubkeyPrefix8,
} from "./agentAppHostname";

/** Confluence SoT: aviz.co.il intranet tunnel policy (page 2583199790). */
export const AGENT_APP_TUNNEL_POLICY = {
  confluencePageId: "2583199790",
  hostnameSuffix: AGENT_APP_INTRANET_SUFFIX,
  /** Per-owner tunnel name prefix on Atlas (`buzz-app-owner-{owner8}`). */
  ownerTunnelNamePrefix: "buzz-app-owner",
  denyPublicQuickTunnels: true,
} as const;

export type AgentAppProvisionResult =
  | {
      status: "provisioned";
      tunnelUrl: string;
    }
  | {
      status: "needs_register";
      tunnelUrl: null;
      hostname: string;
      reason: string;
    };

export function provisionAgentApp(input: {
  agentName: string;
  ownerPubkey: string;
  localUrl?: string | null;
  tunnelUrl?: string | null;
}): AgentAppProvisionResult {
  const hostname = intendedAgentAppHostname(input.agentName, input.ownerPubkey);
  if (input.localUrl && !isLoopbackAgentAppUrl(input.localUrl)) {
    return {
      status: "needs_register",
      tunnelUrl: null,
      hostname,
      reason: "App local URL must be a loopback origin on the caller.",
    };
  }
  if (input.tunnelUrl) {
    if (
      isPolicyAgentAppUrl(input.tunnelUrl) ||
      isPublicAgentAppUrl(input.tunnelUrl)
    ) {
      return { status: "provisioned", tunnelUrl: input.tunnelUrl };
    }
    return {
      status: "needs_register",
      tunnelUrl: null,
      hostname,
      reason:
        "Tunnel URL is not an intranet-gated *.aviz.co.il hostname. trycloudflare is not success.",
    };
  }
  return {
    status: "needs_register",
    tunnelUrl: null,
    hostname,
    reason:
      "Atlas must register this hostname on the owner's intranet tunnel. The caller's Desktop keeps the local origin; do not publish trycloudflare.",
  };
}
