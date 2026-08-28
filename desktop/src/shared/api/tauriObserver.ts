import type { RelayEvent } from "@/shared/api/types";
import { invokeTauri } from "./tauri";
import { isWebClient } from "@/shared/platform/runtime";
import { isTauri } from "@tauri-apps/api/core";
import {
  nip44DecryptFromOtherBrowser,
  nip44EncryptToOtherBrowser,
  signBrowserRelayEvent,
} from "@/shared/platform/browserKeystore";
import { KIND_AGENT_OBSERVER_FRAME } from "@/shared/constants/kinds";

export async function decryptObserverEvent(
  event: RelayEvent,
): Promise<unknown> {
  if (isWebClient() || !isTauri()) {
    try {
      const plaintext = await nip44DecryptFromOtherBrowser(
        event.pubkey,
        event.content,
      );
      return JSON.parse(plaintext);
    } catch {
      return null;
    }
  }
  return invokeTauri<unknown>("decrypt_observer_event", {
    eventJson: JSON.stringify(event),
  });
}

export async function buildObserverControlEvent(input: {
  agentPubkey: string;
  payload: unknown;
}): Promise<RelayEvent> {
  if (isWebClient() || !isTauri()) {
    const encrypted = await nip44EncryptToOtherBrowser(
      input.agentPubkey,
      JSON.stringify(input.payload),
    );
    return signBrowserRelayEvent({
      kind: KIND_AGENT_OBSERVER_FRAME,
      content: encrypted,
      tags: [
        ["p", input.agentPubkey],
        ["c", "control"],
      ],
    });
  }
  const eventJson = await invokeTauri<string>("build_observer_control_event", {
    agentPubkey: input.agentPubkey,
    payload: input.payload,
  });
  return JSON.parse(eventJson) as RelayEvent;
}
