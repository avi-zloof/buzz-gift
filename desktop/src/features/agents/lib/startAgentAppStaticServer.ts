import { isTauri, invoke } from "@tauri-apps/api/core";

export type StartAgentAppStaticServerResult = {
  serverId: string;
  localUrl: string;
};

export async function startAgentAppStaticServer(
  path: string,
): Promise<StartAgentAppStaticServerResult> {
  if (!isTauri()) {
    throw new Error(
      "Serving a local App from disk requires Buzz desktop (Tauri).",
    );
  }
  return invoke<StartAgentAppStaticServerResult>(
    "start_agent_app_static_server",
    {
      path,
    },
  );
}

export async function bindAgentAppStaticServer(
  serverId: string,
  agentPubkey: string,
): Promise<void> {
  if (!isTauri()) return;
  await invoke("bind_agent_app_static_server", {
    serverId,
    agentPubkey,
  });
}

export async function stopAgentAppStaticServer(input: {
  serverId?: string;
  agentPubkey?: string;
}): Promise<void> {
  if (!isTauri()) return;
  await invoke("stop_agent_app_static_server", {
    serverId: input.serverId ?? null,
    agentPubkey: input.agentPubkey ?? null,
  });
}
