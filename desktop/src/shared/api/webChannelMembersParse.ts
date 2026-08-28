import type {
  ChannelMember,
  ChannelRole,
  RelayEvent,
} from "@/shared/api/types";

function getTag(tags: string[][], name: string): string | null {
  return tags.find((tag) => tag[0] === name)?.[1] ?? null;
}

/** Parse kind:39002 p-tags into channel members (role defaults to member). */
export function channelMembersFrom39002Event(ev: RelayEvent): ChannelMember[] {
  const tags = ev.tags ?? [];
  if (!getTag(tags, "d")) {
    throw new Error("kind:39002 missing required `d` tag");
  }

  const seen = new Set<string>();
  const members: ChannelMember[] = [];
  for (const tag of tags) {
    if (tag[0] !== "p") {
      continue;
    }
    const pubkey = tag[1];
    if (!pubkey || seen.has(pubkey)) {
      continue;
    }
    seen.add(pubkey);
    const role = (tag[3]?.trim() || "member") as ChannelRole;
    members.push({
      pubkey,
      role,
      isAgent: role === "bot",
      joinedAt: "",
      displayName: null,
    });
  }
  return members;
}
