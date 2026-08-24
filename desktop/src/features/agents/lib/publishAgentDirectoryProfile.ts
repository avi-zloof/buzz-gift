import { invoke } from "@tauri-apps/api/core";
import { isTauri } from "@/shared/platform/runtime";

export type PublishAgentDirectoryProfileInput = {
  agentPubkey: string;
  displayName: string;
  appUrl: string;
  channelIds: string[];
};

/** Publish kind:10100 with `app_url` so web clients render channel App tabs. */
export async function publishAgentDirectoryProfile(
  input: PublishAgentDirectoryProfileInput,
): Promise<void> {
  if (!isTauri()) {
    throw new Error(
      "Publishing agent App URLs requires Buzz desktop (Tauri).",
    );
  }
  await invoke("publish_managed_agent_directory_profile", {
    agentPubkey: input.agentPubkey,
    displayName: input.displayName,
    appUrl: input.appUrl,
    channelIds: input.channelIds,
  });
}
