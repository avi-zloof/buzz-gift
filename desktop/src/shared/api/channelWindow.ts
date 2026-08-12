import { invokeTauri } from "@/shared/api/tauri";
import type { ChannelPageCursor, RelayEvent } from "@/shared/api/types";
import { isWebClient } from "@/shared/platform/runtime";
import { webGetChannelWindowEvents } from "@/shared/api/webRelayBridge";

/** Fetch the flat Nostr event array for one server-assembled channel window. */
export async function getChannelWindowEvents(
  channelId: string,
  cursor: ChannelPageCursor | null = null,
  limitRows = 50,
): Promise<RelayEvent[]> {
  if (isWebClient()) {
    return webGetChannelWindowEvents(channelId, cursor, limitRows);
  }
  return invokeTauri<RelayEvent[]>("get_channel_window", {
    channelId,
    limitRows,
    cursor: cursor
      ? { created_at: cursor.createdAt, event_id: cursor.eventId }
      : null,
  });
}
