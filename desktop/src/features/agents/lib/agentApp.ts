import { normalizePubkey } from "@/shared/lib/pubkey";
import type {
  ChannelMember,
  ManagedAgent,
  RelayAgent,
} from "@/shared/api/types";
/** Optional App capability, stored on the instance as env until a dedicated record field exists. */
export const AGENT_APP_ENV = {
  enabled: "BUZZ_AGENT_APP",
  title: "BUZZ_AGENT_APP_TITLE",
  localUrl: "BUZZ_AGENT_APP_LOCAL_URL",
  localPath: "BUZZ_AGENT_APP_LOCAL_PATH",
  localPort: "BUZZ_AGENT_APP_LOCAL_PORT",
  tunnelUrl: "BUZZ_AGENT_APP_TUNNEL_URL",
} as const;

export const AGENT_APP_INTRANET_SUFFIX = ".aviz.co.il";

export type AgentAppStatus = "online" | "offline" | "pending";

export type ChannelAgentApp = {
  pubkey: string;
  name: string;
  title: string;
  localUrl: string | null;
  tunnelUrl: string | null;
  status: AgentAppStatus;
};

export type AgentAppEnv = {
  configured: boolean;
  title: string | null;
  localUrl: string | null;
  tunnelUrl: string | null;
};

export function parseAgentAppEnv(
  envVars: Record<string, string> | undefined,
): AgentAppEnv {
  const env = envVars ?? {};
  const flag = (env[AGENT_APP_ENV.enabled] ?? "").trim().toLowerCase();
  const title = env[AGENT_APP_ENV.title]?.trim() || null;
  const localUrl = env[AGENT_APP_ENV.localUrl]?.trim() || null;
  const tunnelUrl = env[AGENT_APP_ENV.tunnelUrl]?.trim() || null;
  return {
    configured: flag === "1" || flag === "true",
    title,
    localUrl,
    tunnelUrl,
  };
}

export function agentAppEnvVars(input: {
  title: string;
  localUrl?: string | null;
  tunnelUrl?: string | null;
  localPath?: string | null;
  localPort?: number | null;
}): Record<string, string> {
  return {
    [AGENT_APP_ENV.enabled]: "1",
    [AGENT_APP_ENV.title]: input.title,
    ...(input.localUrl ? { [AGENT_APP_ENV.localUrl]: input.localUrl } : {}),
    ...(input.localPath ? { [AGENT_APP_ENV.localPath]: input.localPath } : {}),
    ...(input.localPort
      ? { [AGENT_APP_ENV.localPort]: String(input.localPort) }
      : {}),
    ...(input.tunnelUrl ? { [AGENT_APP_ENV.tunnelUrl]: input.tunnelUrl } : {}),
  };
}

export function isLoopbackAgentAppUrl(url: string): boolean {
  try {
    const parsed = new URL(url);
    if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
      return false;
    }
    return (
      parsed.hostname === "localhost" ||
      parsed.hostname === "127.0.0.1" ||
      parsed.hostname === "[::1]"
    );
  } catch {
    return false;
  }
}

/** Intranet-gated named hostname. trycloudflare is never a published success. */
export function isPolicyAgentAppUrl(url: string): boolean {
  try {
    const parsed = new URL(url);
    if (parsed.protocol !== "https:") return false;
    const host = parsed.hostname.toLowerCase();
    if (host.includes("trycloudflare.com")) return false;
    return host === "aviz.co.il" || host.endsWith(AGENT_APP_INTRANET_SUFFIX);
  } catch {
    return false;
  }
}

/** Public https URL attached directly (path 3 — no tunnel provisioning). */
export function isPublicAgentAppUrl(url: string): boolean {
  try {
    const parsed = new URL(url);
    if (parsed.protocol !== "https:") return false;
    const host = parsed.hostname.toLowerCase();
    if (host.includes("trycloudflare.com")) return false;
    return !isLoopbackAgentAppUrl(url);
  } catch {
    return false;
  }
}

export function isSafeAgentAppUrl(url: string): boolean {
  return (
    isPolicyAgentAppUrl(url) ||
    isLoopbackAgentAppUrl(url) ||
    isPublicAgentAppUrl(url)
  );
}

function sanitizeLocalUrl(url: string | null | undefined): string | null {
  return url && isLoopbackAgentAppUrl(url) ? url : null;
}

function sanitizePublishedAppUrl(url: string | null | undefined): string | null {
  return url && isSafeAgentAppUrl(url) ? url : null;
}

/** Channel membership alone — agent identity comes from kind:10100 / managed agent records. */
function isChannelMember(
  pubkey: string,
  members: readonly ChannelMember[] | undefined,
  memberPubkeys: readonly string[] | undefined,
): boolean {
  const key = normalizePubkey(pubkey);
  if (
    members?.some((member) => normalizePubkey(member.pubkey) === key)
  ) {
    return true;
  }
  return (
    memberPubkeys?.some((candidate) => normalizePubkey(candidate) === key) ??
    false
  );
}

export function channelAgentAppFromRelayProfile(
  agent: Pick<RelayAgent, "pubkey" | "name" | "appUrl">,
): ChannelAgentApp | null {
  const tunnelUrl = sanitizePublishedAppUrl(agent.appUrl);
  if (!tunnelUrl) return null;
  return {
    pubkey: normalizePubkey(agent.pubkey),
    name: agent.name,
    title: agent.name.trim() || agent.name,
    localUrl: null,
    tunnelUrl,
    status: "online",
  };
}

/**
 * Channel members that are relay agents (kind:10100) with a published App URL.
 */
export function listChannelAgentAppsFromRelayProfiles({
  relayAgents = [],
  members,
  memberPubkeys,
}: {
  relayAgents?: readonly Pick<RelayAgent, "pubkey" | "name" | "appUrl">[];
  members?: readonly ChannelMember[];
  memberPubkeys?: readonly string[];
}): ChannelAgentApp[] {
  const apps: ChannelAgentApp[] = [];
  for (const agent of relayAgents) {
    if (!isChannelMember(agent.pubkey, members, memberPubkeys)) continue;
    const app = channelAgentAppFromRelayProfile(agent);
    if (app) apps.push(app);
  }
  return apps;
}

/**
 * Channel App tabs come from kind:10100 agent profiles (relay-visible members)
 * plus optional local managed-agent env on this machine.
 */
export function listChannelAgentApps({
  relayAgents = [],
  managedAgents = [],
  members,
  memberPubkeys,
}: {
  relayAgents?: readonly Pick<RelayAgent, "pubkey" | "name" | "appUrl">[];
  managedAgents?: readonly Pick<
    ManagedAgent,
    "pubkey" | "name" | "envVars" | "backend"
  >[];
  members?: readonly ChannelMember[];
  memberPubkeys?: readonly string[];
}): ChannelAgentApp[] {
  const byPubkey = new Map<string, ChannelAgentApp>();
  for (const app of listChannelAgentAppsFromRelayProfiles({
    relayAgents,
    members,
    memberPubkeys,
  })) {
    byPubkey.set(normalizePubkey(app.pubkey), app);
  }
  for (const agent of managedAgents) {
    if (agent.backend.type !== "local") continue;
    if (!isChannelMember(agent.pubkey, members, memberPubkeys)) continue;
    const parsed = parseAgentAppEnv(agent.envVars);
    const key = normalizePubkey(agent.pubkey);
    const existing = byPubkey.get(key);
    const localUrl = sanitizeLocalUrl(parsed.localUrl);
    const tunnelUrl =
      sanitizePublishedAppUrl(parsed.tunnelUrl) ??
      existing?.tunnelUrl ??
      null;
    byPubkey.set(key, {
      pubkey: key,
      name: existing?.name || agent.name,
      title: parsed.title || existing?.title || agent.name,
      localUrl,
      tunnelUrl,
      status: tunnelUrl
        ? (existing?.status ?? "online")
        : parsed.configured || existing
          ? "pending"
          : "pending",
    });
  }
  return [...byPubkey.values()];
}

export function channelAgentAppTabLabel(
  apps: readonly ChannelAgentApp[],
  app: ChannelAgentApp,
): string {
  if (
    apps.length === 1 &&
    app.tunnelUrl &&
    isPolicyAgentAppUrl(app.tunnelUrl)
  ) {
    return "See tunnel";
  }
  return app.title.trim() || app.name;
}
