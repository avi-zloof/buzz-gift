import { ExternalLink, Globe } from "lucide-react";

import type { ChannelWebsite } from "@/features/channels/lib/channelWebsites";
import { channelWebsiteTabLabel } from "@/features/channels/lib/channelWebsites";
import { Button } from "@/shared/ui/button";

type ChannelWebsitePaneProps = {
  website: ChannelWebsite;
};

export function ChannelWebsitePane({ website }: ChannelWebsitePaneProps) {
  const label = channelWebsiteTabLabel(website);

  return (
    <div
      className="flex min-h-0 flex-1 flex-col"
      data-testid="channel-website-pane"
    >
      <div className="flex items-center justify-end gap-2 border-b px-4 py-2">
        <Button asChild size="sm" type="button" variant="outline">
          <a
            data-testid="channel-website-open-external"
            href={website.url}
            rel="noopener noreferrer"
            target="_blank"
          >
            <ExternalLink className="h-3.5 w-3.5" />
            Open {label}
          </a>
        </Button>
      </div>
      <iframe
        className="min-h-0 w-full flex-1 border-0 bg-background"
        data-testid="channel-website-frame"
        src={website.url}
        title={label}
      />
      <div className="sr-only">
        <Globe aria-hidden />
      </div>
    </div>
  );
}
