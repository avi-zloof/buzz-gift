import { getCanvas, setCanvas } from "@/shared/api/tauri";
import { isWebClient } from "@/shared/platform/runtime";

export const WELCOME_CANVAS_CONTENT = `# Welcome to Buzz

This private channel is your home base for getting oriented in this community.

## Work with your agents

- Mention an agent when you want its help.
- Bring multiple agents into the same conversation when you want different perspectives.
- Keep decisions, progress, and results in the channel so everyone shares the same context.

## Try something

Share something you are building, or ask a question to see how agents can help.

## Get help

Ask a question here, or read the [Buzz user guide](https://github.com/block/buzz#readme).
`;

type WelcomeCanvasClient = {
  getCanvas: typeof getCanvas;
  setCanvas: typeof setCanvas;
};

/** Seed the Welcome canvas without overwriting anything the user has written. */
export async function ensureWelcomeCanvas(
  channelId: string,
  client: WelcomeCanvasClient = { getCanvas, setCanvas },
) {
  if (isWebClient()) {
    return false;
  }
  const existing = await client.getCanvas(channelId);
  // Nullish (not `!== null`) so an absent field can never masquerade as an
  // existing canvas — that exact mismatch silently skipped seeding before.
  if (existing.updatedAt != null || existing.author != null) {
    return false;
  }

  await client.setCanvas({ channelId, content: WELCOME_CANVAS_CONTENT });
  return true;
}
