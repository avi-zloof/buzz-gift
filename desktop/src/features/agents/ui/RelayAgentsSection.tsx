import * as React from "react";
import { Bot, Info } from "lucide-react";

import { WebAgentControlNotice } from "@/features/agents/ui/WebAgentControlNotice";
import { useRelayAgentsQuery } from "@/features/agents/hooks";
import { useChannelsQuery } from "@/features/channels/hooks";
import { Badge } from "@/shared/ui/badge";
import { Card, CardContent, CardHeader, CardTitle } from "@/shared/ui/card";
import type { RelayAgent } from "@/shared/api/types";
import { normalizePubkey } from "@/shared/lib/pubkey";

type RelayAgentsSectionProps = {
  onOpenAgentProfile: (pubkey: string) => void;
};

function channelLabel(
  agent: RelayAgent,
  channelIdToName: Record<string, string>,
) {
  if (agent.channels.length > 0) {
    return agent.channels.slice(0, 3).join(", ");
  }
  const names = agent.channelIds
    .map((id) => channelIdToName[id])
    .filter(Boolean)
    .slice(0, 3);
  return names.length > 0 ? names.join(", ") : "No channels listed";
}

export function RelayAgentsSection({
  onOpenAgentProfile,
}: RelayAgentsSectionProps) {
  const relayAgentsQuery = useRelayAgentsQuery();
  const channelsQuery = useChannelsQuery();
  const relayAgents = relayAgentsQuery.data ?? [];

  const channelIdToName = React.useMemo(() => {
    const map: Record<string, string> = {};
    for (const channel of channelsQuery.data ?? []) {
      map[channel.id] = channel.name;
    }
    return map;
  }, [channelsQuery.data]);

  if (relayAgentsQuery.isLoading) {
    return (
      <section className="space-y-3" data-testid="relay-agents-section">
        <h2 className="text-sm font-medium text-muted-foreground">
          Community agents
        </h2>
        <p className="text-sm text-muted-foreground">Loading relay agents…</p>
      </section>
    );
  }

  if (relayAgents.length === 0) {
    return (
      <section className="space-y-3" data-testid="relay-agents-section">
        <h2 className="text-sm font-medium text-muted-foreground">
          Community agents
        </h2>
        <Card>
          <CardContent className="flex items-start gap-3 py-4 text-sm text-muted-foreground">
            <Info className="mt-0.5 size-4 shrink-0" aria-hidden />
            <p>
              No kind:10100 agents are registered on this relay yet. @mention a
              remote agent that is already running in a channel, or use the Buzz
              desktop app to start a local harness.
            </p>
          </CardContent>
        </Card>
      </section>
    );
  }

  return (
    <section className="space-y-3" data-testid="relay-agents-section">
      <div className="space-y-1">
        <h2 className="text-sm font-medium text-muted-foreground">
          Community agents
        </h2>
        <p className="text-xs text-muted-foreground">
          Live agents on the relay (kind:10100). The web client can @mention
          them when they are channel members; local process start requires Buzz
          desktop.
        </p>
      </div>
      <WebAgentControlNotice variant="directory" />
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
        {relayAgents.map((agent) => (
          <Card
            key={normalizePubkey(agent.pubkey)}
            className="cursor-pointer transition-colors hover:bg-muted/40"
            data-testid={`relay-agent-card-${agent.name.toLowerCase().replace(/\s+/g, "-")}`}
            onClick={() => onOpenAgentProfile(agent.pubkey)}
            onKeyDown={(event) => {
              if (event.key === "Enter" || event.key === " ") {
                event.preventDefault();
                onOpenAgentProfile(agent.pubkey);
              }
            }}
            role="button"
            tabIndex={0}
          >
            <CardHeader className="flex flex-row items-center gap-3 space-y-0 pb-2">
              <div className="flex size-9 items-center justify-center rounded-full bg-primary/10 text-primary">
                <Bot className="size-4" aria-hidden />
              </div>
              <div className="min-w-0 flex-1">
                <CardTitle className="truncate text-base">
                  {agent.name}
                </CardTitle>
                <Badge variant="secondary" className="text-2xs capitalize">
                  {agent.status}
                </Badge>
              </div>
            </CardHeader>
            <CardContent className="space-y-2 pt-0 text-sm">
              <p className="truncate text-muted-foreground">
                {channelLabel(agent, channelIdToName)}
              </p>
              {agent.respondTo ? (
                <Badge variant="secondary" className="text-2xs">
                  Responds: {agent.respondTo}
                </Badge>
              ) : null}
              {agent.respondToAllowlist.length > 0 ? (
                <Badge variant="outline" className="text-2xs">
                  Allowlist: {agent.respondToAllowlist.length} people
                </Badge>
              ) : null}
            </CardContent>
          </Card>
        ))}
      </div>
    </section>
  );
}
