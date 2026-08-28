import {
  AGENT_APP_ENV,
  agentAppEnvVars,
  isLoopbackAgentAppUrl,
  isPublicAgentAppUrl,
} from "./agentApp";
import { intendedAgentAppHostname } from "./agentAppHostname";

export type AgentAppMode = "none" | "public_url" | "localhost" | "local_path";

export type PersistedAgentAppConfig = {
  title: string;
  mode: AgentAppMode;
  localUrl?: string | null;
  localPath?: string | null;
  localPort?: number | null;
  tunnelUrl?: string | null;
  tunnelHostname?: string | null;
};

function parseLocalPort(localUrl: string | undefined): number | undefined {
  if (!localUrl) return undefined;
  try {
    const port = Number(new URL(localUrl).port);
    return Number.isInteger(port) && port > 0 ? port : undefined;
  } catch {
    return undefined;
  }
}

/** Build durable record fields from a provisioner create result. */
export function buildPersistedAgentAppConfig(input: {
  displayName: string;
  ownerPubkey?: string;
  appUrl?: string;
  localAppUrl?: string;
  localAppPath?: string;
  publishedAppUrl: string | null;
  resolvedLocalUrl?: string;
}): PersistedAgentAppConfig | null {
  const published = input.publishedAppUrl?.trim() || null;
  const localUrl =
    input.resolvedLocalUrl?.trim() || input.localAppUrl?.trim() || null;
  const localPath = input.localAppPath?.trim() || null;
  const directUrl = input.appUrl?.trim() || null;

  if (!published && !localUrl && !localPath && !directUrl) {
    return null;
  }

  const tunnelHostname =
    published && input.ownerPubkey
      ? intendedAgentAppHostname(input.displayName, input.ownerPubkey)
      : null;

  if (localPath) {
    const port = parseLocalPort(localUrl ?? undefined);
    return {
      title: input.displayName,
      mode: "local_path",
      localUrl,
      localPath,
      localPort: port ?? null,
      tunnelUrl: published,
      tunnelHostname,
    };
  }

  if (localUrl && isLoopbackAgentAppUrl(localUrl)) {
    return {
      title: input.displayName,
      mode: "localhost",
      localUrl,
      tunnelUrl: published,
      tunnelHostname,
    };
  }

  const publicUrl =
    (directUrl && isPublicAgentAppUrl(directUrl) ? directUrl : null) ??
    published;
  if (!publicUrl) return null;

  return {
    title: input.displayName,
    mode: "public_url",
    tunnelUrl: publicUrl,
  };
}

export function agentAppEnvWithPersistedConfig(
  config: PersistedAgentAppConfig,
): Record<string, string> {
  return agentAppEnvVars({
    title: config.title,
    localUrl: config.localUrl,
    tunnelUrl: config.tunnelUrl,
    localPath: config.localPath,
    localPort: config.localPort,
  });
}

export { AGENT_APP_ENV };
