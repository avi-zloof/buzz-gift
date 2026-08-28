import * as React from "react";

import type {
  ChannelMember,
  ManagedAgent,
  RelayAgent,
} from "@/shared/api/types";

import { listChannelAgentApps, type ChannelAgentApp } from "./lib/agentApp";

export function useChannelAgentAppSurface({
  channelId,
  managedAgents,
  relayAgents,
  members,
  memberPubkeys,
}: {
  channelId: string | null;
  managedAgents: readonly ManagedAgent[];
  relayAgents?: readonly RelayAgent[];
  members?: readonly ChannelMember[];
  memberPubkeys?: readonly string[];
}): {
  agentApps: ChannelAgentApp[];
  channelSurface: "chat" | string;
  setChannelSurface: (surface: "chat" | string) => void;
  activeAgentApp: ChannelAgentApp | null;
} {
  const [channelSurface, setChannelSurface] = React.useState<"chat" | string>(
    "chat",
  );
  const [surfaceChannelId, setSurfaceChannelId] = React.useState(channelId);
  if (channelId !== surfaceChannelId) {
    setSurfaceChannelId(channelId);
    setChannelSurface("chat");
  }

  const agentApps = React.useMemo(
    () =>
      listChannelAgentApps({
        relayAgents,
        managedAgents,
        members,
        memberPubkeys,
      }),
    [managedAgents, members, memberPubkeys, relayAgents],
  );
  React.useEffect(() => {
    if (
      channelSurface !== "chat" &&
      !agentApps.some((app) => app.pubkey === channelSurface)
    ) {
      setChannelSurface("chat");
    }
  }, [agentApps, channelSurface]);

  return {
    agentApps,
    channelSurface,
    setChannelSurface,
    activeAgentApp:
      channelSurface === "chat"
        ? null
        : (agentApps.find((app) => app.pubkey === channelSurface) ?? null),
  };
}
