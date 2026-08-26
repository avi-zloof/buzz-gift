import { invokeTauri } from "@/shared/api/tauri";
import { isWebClient } from "@/shared/platform/runtime";
import { webEditMessage } from "@/shared/api/webRelayBridge";

export async function editMessage(
  channelId: string,
  eventId: string,
  content: string,
  mediaTags?: string[][],
  emojiTags?: string[][],
  mentionPubkeys?: string[],
  suppressLinkPreviews?: boolean,
  mentionTags?: string[][],
): Promise<void> {
  if (isWebClient()) {
    await webEditMessage({
      channelId,
      eventId,
      content,
      mediaTags,
      emojiTags,
    });
    return;
  }
  await invokeTauri("edit_message", {
    input: {
      channelId,
      eventId,
      content,
      mediaTags: mediaTags ?? [],
      emojiTags: emojiTags ?? [],
      mentionPubkeys: mentionPubkeys ?? [],
      suppressLinkPreviews: suppressLinkPreviews ?? false,
      mentionTags: mentionTags ?? null,
    },
  });
}
