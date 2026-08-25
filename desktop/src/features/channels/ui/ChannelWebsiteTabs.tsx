import { Hash } from "lucide-react";

import {
  channelWebsiteTabLabel,
  type ChannelWebsite,
} from "@/features/channels/lib/channelWebsites";
import { ChannelWebsiteFavicon } from "@/features/channels/ui/ChannelWebsiteFavicon";
import { cn } from "@/shared/lib/cn";
import { Button } from "@/shared/ui/button";

type ChannelSurface = "chat" | string;

type ChannelWebsiteTabsProps = {
  websites: readonly ChannelWebsite[];
  surface: ChannelSurface;
  onSurfaceChange: (surface: ChannelSurface) => void;
};

export function ChannelWebsiteTabs({
  websites,
  surface,
  onSurfaceChange,
}: ChannelWebsiteTabsProps) {
  if (websites.length === 0) return null;

  return (
    <div
      className="flex min-w-0 items-center gap-1 px-5 pb-2"
      data-testid="channel-website-tabs"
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
      {websites.map((website) => {
        const selected = surface === website.id;
        const label = channelWebsiteTabLabel(website);
        return (
          <Button
            aria-label={`${label} website tab`}
            aria-pressed={selected}
            className={cn(
              "h-7 gap-1 px-2.5 text-sm",
              selected
                ? "bg-accent text-accent-foreground"
                : "text-muted-foreground",
            )}
            data-testid={`channel-website-tab-${website.id}`}
            key={website.id}
            onClick={() => onSurfaceChange(website.id)}
            size="sm"
            type="button"
            variant="ghost"
          >
            <ChannelWebsiteFavicon label={label} url={website.url} />
            {label}
          </Button>
        );
      })}
    </div>
  );
}
