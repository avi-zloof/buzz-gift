import {
  AGENT_APP_INTRANET_SUFFIX,
  isLoopbackAgentAppUrl,
  isPolicyAgentAppUrl,
  isPublicAgentAppUrl,
} from "./agentApp";

/** Confluence SoT: aviz.co.il intranet tunnel policy (page 2583199790). */
export const AGENT_APP_TUNNEL_POLICY = {
  confluencePageId: "2583199790",
  hostnameSuffix: AGENT_APP_INTRANET_SUFFIX,
  namedTunnel: "connect-local-aviz",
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

function slugFromAgentName(name: string): string {
  const slug = name
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 48);
  return slug || "agent-app";
}

export function intendedAgentAppHostname(agentName: string): string {
  return `https://buzz-app-${slugFromAgentName(agentName)}${AGENT_APP_INTRANET_SUFFIX}`;
}

/**
 * Caller-side App provision. A published success is only an intranet-gated
 * `*.aviz.co.il` hostname. This never starts or returns trycloudflare.
 *
 * Named-tunnel registration lives on Atlas (`add-gated-hostname.sh` + master
 * token). Luf can persist the local origin and publish a pending pin; it
 * cannot mint a live hostname from here.
 */
export function provisionAgentApp(input: {
  agentName: string;
  localUrl?: string | null;
  tunnelUrl?: string | null;
}): AgentAppProvisionResult {
  if (input.localUrl && !isLoopbackAgentAppUrl(input.localUrl)) {
    return {
      status: "needs_register",
      tunnelUrl: null,
      hostname: intendedAgentAppHostname(input.agentName),
      reason: "App local URL must be a loopback origin on the caller.",
    };
  }
  if (input.tunnelUrl) {
    if (isPolicyAgentAppUrl(input.tunnelUrl) || isPublicAgentAppUrl(input.tunnelUrl)) {
      return { status: "provisioned", tunnelUrl: input.tunnelUrl };
    }
    return {
      status: "needs_register",
      tunnelUrl: null,
      hostname: intendedAgentAppHostname(input.agentName),
      reason:
        "Tunnel URL is not an intranet-gated *.aviz.co.il hostname. trycloudflare is not success.",
    };
  }
  return {
    status: "needs_register",
    tunnelUrl: null,
    hostname: intendedAgentAppHostname(input.agentName),
    reason:
      "Atlas must register this hostname on the named intranet tunnel (intranet-gate). The caller's Desktop keeps the local origin; do not publish trycloudflare.",
  };
}
