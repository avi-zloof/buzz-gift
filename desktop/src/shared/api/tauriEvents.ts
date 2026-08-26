import { invokeTauri } from "@/shared/api/tauri";
import { isWebClient } from "@/shared/platform/runtime";
import { webGetEventById } from "@/shared/api/webRelayBridge";
import type { RelayEvent } from "@/shared/api/types";

export async function getEventById(eventId: string): Promise<RelayEvent> {
  if (isWebClient()) {
    return webGetEventById(eventId);
  }
  const eventJson = await invokeTauri<string>("get_event", { eventId });
  return JSON.parse(eventJson) as RelayEvent;
}

export async function getEventsByIds(
  eventIds: string[],
): Promise<RelayEvent[]> {
  if (eventIds.length === 0) return [];
  return invokeTauri<RelayEvent[]>("get_events", { eventIds });
}
