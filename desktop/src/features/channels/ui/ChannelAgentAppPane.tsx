import { ExternalLink, Globe } from "lucide-react";

import {
  isPublicAgentAppUrl,
  isSafeAgentAppUrl,
  type ChannelAgentApp,
} from "@/features/agents/lib/agentApp";
import { Button } from "@/shared/ui/button";

type ChannelAgentAppPaneProps = {
  app: ChannelAgentApp;
};

export function ChannelAgentAppPane({ app }: ChannelAgentAppPaneProps) {
  const embedUrl = [app.tunnelUrl, app.localUrl].find(
    (url) => url && isSafeAgentAppUrl(url),
  );
  const isPublicEmbed = embedUrl ? isPublicAgentAppUrl(embedUrl) : false;

  return (
    <div
      className="flex min-h-0 flex-1 flex-col"
      data-testid="channel-agent-app-pane"
    >
      {embedUrl ? (
        <>
          {isPublicEmbed ? (
            <div className="flex items-center justify-end gap-2 border-b px-4 py-2">
              <Button asChild size="sm" type="button" variant="outline">
                <a
                  data-testid="channel-agent-app-open-external"
                  href={embedUrl}
                  rel="noopener noreferrer"
                  target="_blank"
                >
                  <ExternalLink className="h-3.5 w-3.5" />
                  Open {app.title}
                </a>
              </Button>
            </div>
          ) : null}
          <iframe
            className="min-h-0 w-full flex-1 border-0 bg-background"
            data-testid="channel-agent-app-frame"
            src={embedUrl}
            title={app.title}
          />
        </>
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
