import { Globe } from "lucide-react";

import {
  isSafeAgentAppUrl,
  type ChannelAgentApp,
} from "@/features/agents/lib/agentApp";
import { RemoteEmbedFrame } from "@/features/channels/ui/RemoteEmbedFrame";

type ChannelAgentAppPaneProps = {
  app: ChannelAgentApp;
};

export function ChannelAgentAppPane({ app }: ChannelAgentAppPaneProps) {
  const embedUrl = [app.tunnelUrl, app.localUrl].find(
    (url) => url && isSafeAgentAppUrl(url),
  );

  return (
    <div
      className="flex min-h-0 flex-1 flex-col"
      data-testid="channel-agent-app-pane"
    >
      {embedUrl ? (
        <RemoteEmbedFrame
          src={embedUrl}
          testId="channel-agent-app-frame"
          title={app.title}
        />
      ) : (
        <div className="flex min-h-0 flex-1 flex-col items-center justify-center gap-3 px-8 text-center">
          <Globe className="h-8 w-8 text-muted-foreground" />
          <div className="space-y-1">
            <p className="text-base font-medium">{app.name}</p>
            <p className="max-w-md text-sm text-muted-foreground">
              This agent is in the channel, but no App URL is published yet. A
              public trycloudflare URL is not a valid App.
            </p>
          </div>
        </div>
      )}
    </div>
  );
}
