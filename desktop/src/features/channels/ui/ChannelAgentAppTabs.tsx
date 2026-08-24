import { Hash, Globe } from "lucide-react";

import {
  channelAgentAppTabLabel,
  type ChannelAgentApp,
} from "@/features/agents/lib/agentApp";
import { cn } from "@/shared/lib/cn";
import { Button } from "@/shared/ui/button";

type ChannelSurface = "chat" | string;

type ChannelAgentAppTabsProps = {
  apps: readonly ChannelAgentApp[];
  surface: ChannelSurface;
  onSurfaceChange: (surface: ChannelSurface) => void;
};

export function ChannelAgentAppTabs({
  apps,
  surface,
  onSurfaceChange,
}: ChannelAgentAppTabsProps) {
  if (apps.length === 0) return null;

  return (
    <div
      className="flex min-w-0 items-center gap-1 px-5 pb-2"
      data-testid="channel-agent-app-tabs"
    >
      <Button
        aria-pressed={surface === "chat"}
        className={cn(
          "h-7 gap-1 px-2.5 text-sm",
          surface === "chat"
            ? "bg-accent text-accent-foreground"
            : "text-muted-foreground",
        )}
        data-testid="channel-surface-chat"
        onClick={() => onSurfaceChange("chat")}
        size="sm"
        type="button"
        variant="ghost"
      >
        <Hash className="h-3.5 w-3.5" />
        Chat
      </Button>
      {apps.map((app) => {
        const selected = surface === app.pubkey;
        return (
          <Button
            aria-label={`${channelAgentAppTabLabel(apps, app)} for ${app.name}`}
            aria-pressed={selected}
            className={cn(
              "h-7 gap-1 px-2.5 text-sm",
              selected
                ? "bg-accent text-accent-foreground"
                : "text-muted-foreground",
            )}
            data-testid={`channel-agent-app-tab-${app.pubkey}`}
            key={app.pubkey}
            onClick={() => onSurfaceChange(app.pubkey)}
            size="sm"
            type="button"
            variant="ghost"
          >
            <Globe className="h-3.5 w-3.5" />
            {channelAgentAppTabLabel(apps, app)}
          </Button>
        );
      })}
    </div>
  );
}
