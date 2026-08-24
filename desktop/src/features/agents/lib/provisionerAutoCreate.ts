import {
  agentAppEnvVars,
  isPublicAgentAppUrl,
} from "./agentApp";
import { provisionAgentApp } from "./provisionAgentApp";
import { publishAgentDirectoryProfile } from "./publishAgentDirectoryProfile";
import { requestTunnelHostnameRegistration } from "./requestTunnelHostname";

export type ProvisionerAppConfig = {
  envVars: Record<string, string>;
  publishedAppUrl: string | null;
};

/** Resolve App env + published URL for a provisioner draft-create request. */
export async function resolveProvisionerAppConfig(input: {
  displayName: string;
  appUrl?: string;
  localAppUrl?: string;
}): Promise<ProvisionerAppConfig> {
  const appUrl = input.appUrl?.trim() || undefined;
  const localAppUrl = input.localAppUrl?.trim() || undefined;
  if (!appUrl && !localAppUrl) {
    return { envVars: {}, publishedAppUrl: null };
  }

  let tunnelUrl: string | null = null;
  const initial = provisionAgentApp({
    agentName: input.displayName,
    localUrl: localAppUrl,
    tunnelUrl: appUrl,
  });
  if (initial.status === "provisioned") {
    tunnelUrl = initial.tunnelUrl;
  } else if (localAppUrl) {
    const registered = await requestTunnelHostnameRegistration({
      agentName: input.displayName,
      localUrl: localAppUrl,
    });
    if (registered.status === "registered") {
      tunnelUrl = registered.tunnelUrl;
    }
  }

  const publishedAppUrl =
    tunnelUrl ?? (appUrl && isPublicAgentAppUrl(appUrl) ? appUrl : null);
  const envVars =
    publishedAppUrl || localAppUrl
      ? agentAppEnvVars({
          title: input.displayName,
          localUrl: localAppUrl,
          tunnelUrl: publishedAppUrl,
        })
      : {};

  return { envVars, publishedAppUrl };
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
