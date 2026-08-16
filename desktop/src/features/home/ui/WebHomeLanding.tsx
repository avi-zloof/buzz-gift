import { Bell, Hash, Lock } from "lucide-react";
import * as React from "react";

import { useNotificationSettings } from "@/features/notifications/hooks";
import type { Channel } from "@/shared/api/types";
import { Button } from "@/shared/ui/button";

type WebHomeLandingProps = {
  channels: Channel[] | undefined;
  currentPubkey?: string;
  onOpenChannel: (channelId: string) => void;
};

function channelSortKey(channel: Channel): string {
  return (channel.name ?? channel.id).toLowerCase();
}

export function WebHomeLanding({
  channels,
  currentPubkey,
  onOpenChannel,
}: WebHomeLandingProps) {
  const notifications = useNotificationSettings(currentPubkey);
  const visibleChannels = React.useMemo(() => {
    return (channels ?? [])
      .filter((channel) => channel.channelType !== "dm")
      .slice()
      .sort((left, right) =>
        channelSortKey(left).localeCompare(channelSortKey(right)),
      )
      .slice(0, 8);
  }, [channels]);

  const permission = notifications.permission;
  const showNotificationCta =
    permission === "default" ||
    (permission === "granted" && !notifications.settings.desktopEnabled);
  const notificationBlocked =
    permission === "denied" || permission === "unsupported";

  return (
    <section
      className="flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden bg-background"
      data-testid="web-home-landing"
    >
      <div className="min-h-0 flex-1 overflow-y-auto px-6 py-8">
        <div className="mx-auto flex w-full max-w-xl flex-col gap-6">
          <div>
            <p className="text-xl font-semibold tracking-tight">
              Pick a channel to start
            </p>
            <p className="mt-2 text-sm leading-6 text-muted-foreground">
              Mentions and inbox aggregation stay on desktop for now. On the
              web, open a channel from here or the sidebar.
            </p>
          </div>

          {visibleChannels.length > 0 ? (
            <ul className="grid gap-2 sm:grid-cols-2">
              {visibleChannels.map((channel) => {
                const locked = channel.visibility === "private";
                return (
                  <li key={channel.id}>
                    <button
                      className="flex w-full items-center gap-2 rounded-xl border border-border/60 bg-card/70 px-3 py-2.5 text-left text-sm font-medium transition-colors hover:bg-muted/60"
                      data-testid={`web-home-channel-${channel.id}`}
                      onClick={() => onOpenChannel(channel.id)}
                      type="button"
                    >
                      {locked ? (
                        <Lock className="h-4 w-4 shrink-0 text-muted-foreground" />
                      ) : (
                        <Hash className="h-4 w-4 shrink-0 text-muted-foreground" />
                      )}
                      <span className="min-w-0 truncate">
                        {channel.name ?? channel.id}
                      </span>
                    </button>
                  </li>
                );
              })}
            </ul>
          ) : (
            <p className="text-sm text-muted-foreground">
              Channels will show up here once the sidebar finishes loading.
            </p>
          )}

          {showNotificationCta ? (
            <div className="rounded-xl border border-border/60 bg-muted/30 px-4 py-3">
              <p className="text-sm font-medium">Browser notifications</p>
              <p className="mt-1 text-sm text-muted-foreground">
                Turn these on if you want a ping when a DM or mention arrives
                while this tab is in the background.
              </p>
              <Button
                className="mt-3"
                data-testid="web-home-enable-notifications"
                disabled={notifications.isUpdatingDesktopEnabled}
                onClick={() => {
                  void notifications.setDesktopEnabled(true);
                }}
                type="button"
                variant="secondary"
              >
                <Bell className="h-4 w-4" />
                {notifications.isUpdatingDesktopEnabled
                  ? "Requesting…"
                  : "Enable notifications"}
              </Button>
            </div>
          ) : null}

          {notificationBlocked ? (
            <p className="text-sm text-muted-foreground">
              Notifications are blocked for this site. Enable them in the
              browser if you want background alerts.
            </p>
          ) : null}

          {notifications.errorMessage ? (
            <p className="text-sm text-destructive">
              {notifications.errorMessage}
            </p>
          ) : null}
        </div>
      </div>
    </section>
  );
}
