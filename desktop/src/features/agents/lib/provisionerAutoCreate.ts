import {
  agentAppEnvVars,
  isPublicAgentAppUrl,
} from "./agentApp";
import {
  agentAppEnvWithPersistedConfig,
  buildPersistedAgentAppConfig,
  type PersistedAgentAppConfig,
} from "./agentAppConfig";
import { provisionAgentApp } from "./provisionAgentApp";
import { publishAgentDirectoryProfile } from "./publishAgentDirectoryProfile";
import { requestTunnelHostnameRegistration } from "./requestTunnelHostname";
import { startAgentAppStaticServer } from "./startAgentAppStaticServer";
import { getIdentity } from "@/shared/api/tauriIdentity";

export type ProvisionerAppConfig = {
  envVars: Record<string, string>;
  publishedAppUrl: string | null;
  staticServerId?: string;
  agentApp: PersistedAgentAppConfig | null;
};

function appProvisionFailure(message: string): never {
  throw new Error(message);
}

/** Resolve App env + published URL for a provisioner draft-create request. */
export async function resolveProvisionerAppConfig(input: {
  displayName: string;
  appUrl?: string;
  localAppUrl?: string;
  localAppPath?: string;
}): Promise<ProvisionerAppConfig> {
  const appUrl = input.appUrl?.trim() || undefined;
  let localAppUrl = input.localAppUrl?.trim() || undefined;
  const localAppPath = input.localAppPath?.trim() || undefined;
  let staticServerId: string | undefined;

  if (localAppPath && localAppUrl) {
    appProvisionFailure(
      "Use only one of local-app-url or local-app-path for agent App provisioning.",
    );
  }

  if (localAppPath) {
    const started = await startAgentAppStaticServer(localAppPath);
    localAppUrl = started.localUrl;
    staticServerId = started.serverId;
  }

  if (!appUrl && !localAppUrl) {
    return { envVars: {}, publishedAppUrl: null, agentApp: null };
  }

  const identity = await getIdentity();
  const ownerPubkey = identity.pubkey;

  let tunnelUrl: string | null = null;
  const initial = provisionAgentApp({
    agentName: input.displayName,
    ownerPubkey,
    localUrl: localAppUrl,
    tunnelUrl: appUrl,
  });
  if (initial.status === "provisioned") {
    tunnelUrl = initial.tunnelUrl;
  } else if (localAppUrl) {
    const registered = await requestTunnelHostnameRegistration({
      ownerPubkey,
      agentName: input.displayName,
      localUrl: localAppUrl,
    });
    if (registered.status === "registered") {
      tunnelUrl = registered.tunnelUrl;
    } else if (registered.status === "failed") {
      appProvisionFailure(
        `Could not register an intranet tunnel for this App: ${registered.reason}`,
      );
    } else {
      appProvisionFailure(
        `Could not register an intranet tunnel for this App: ${registered.reason}`,
      );
    }
  }

  const publishedAppUrl =
    tunnelUrl ?? (appUrl && isPublicAgentAppUrl(appUrl) ? appUrl : null);

  if ((localAppUrl || appUrl) && !publishedAppUrl) {
    appProvisionFailure(
      "Agent App URL was not published — no intranet tunnel or public URL is available.",
    );
  }

  let localPort: number | null = null;
  if (localAppUrl) {
    try {
      const port = Number(new URL(localAppUrl).port);
      localPort = Number.isInteger(port) && port > 0 ? port : null;
    } catch {
      localPort = null;
    }
  }

  const envVars =
    publishedAppUrl || localAppUrl
      ? agentAppEnvVars({
          title: input.displayName,
          localUrl: localAppUrl,
          tunnelUrl: publishedAppUrl,
          localPath: localAppPath,
          localPort,
        })
      : {};

  const agentApp = buildPersistedAgentAppConfig({
    displayName: input.displayName,
    ownerPubkey,
    appUrl,
    localAppUrl,
    localAppPath,
    publishedAppUrl,
    resolvedLocalUrl: localAppUrl,
  });

  return {
    envVars: agentApp ? agentAppEnvWithPersistedConfig(agentApp) : envVars,
    publishedAppUrl,
    staticServerId,
    agentApp,
  };
}

export async function publishProvisionerAppUrl(input: {
  agentPubkey: string;
  displayName: string;
  channelId: string;
  publishedAppUrl: string | null;
}): Promise<void> {
  if (!input.publishedAppUrl) return;
  await publishAgentDirectoryProfile({
    agentPubkey: input.agentPubkey,
    displayName: input.displayName,
    appUrl: input.publishedAppUrl,
    channelIds: [input.channelId],
  });
}
