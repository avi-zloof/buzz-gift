import { useLayoutEffect, useRef } from "react";

import {
  type StartCommunityOnboardingInput,
  isCommunityOnboardingComplete,
} from "@/features/onboarding/communityOnboarding";
import {
  defaultWebRelayWsUrl,
  shouldAutoConnectWebDefaultRelay,
} from "@/shared/platform/webRelayConfig";

type UseWebDefaultCommunityAutoConnectOptions = {
  activeCommunityRelayUrl: string | null | undefined;
  currentPubkey: string | null;
  defaultRelayUrl: string | undefined;
  start: (input: StartCommunityOnboardingInput) => boolean;
  transactionId: string | null | undefined;
};

/**
 * Web builds with `VITE_DEFAULT_RELAY_URL` skip the WelcomeSetup "Join a
 * community" chooser and start connecting immediately.
 */
export function useWebDefaultCommunityAutoConnect({
  activeCommunityRelayUrl,
  currentPubkey,
  defaultRelayUrl,
  start,
  transactionId,
}: UseWebDefaultCommunityAutoConnectOptions): boolean {
  const startedRef = useRef(false);
  const pending =
    shouldAutoConnectWebDefaultRelay() &&
    currentPubkey !== null &&
    transactionId == null &&
    !startedRef.current;

  useLayoutEffect(() => {
    if (!shouldAutoConnectWebDefaultRelay()) return;
    if (!currentPubkey || transactionId || startedRef.current) return;

    const relayUrl =
      activeCommunityRelayUrl ?? defaultRelayUrl ?? defaultWebRelayWsUrl();
    if (isCommunityOnboardingComplete(currentPubkey, relayUrl)) return;

    startedRef.current = true;
    start({
      source: "first-community",
      firstCommunityPage: "join",
      relayUrl,
    });
  }, [
    activeCommunityRelayUrl,
    currentPubkey,
    defaultRelayUrl,
    start,
    transactionId,
  ]);

  return pending;
}
