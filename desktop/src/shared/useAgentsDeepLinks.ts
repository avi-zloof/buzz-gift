import * as React from "react";

import { useAppNavigation } from "@/app/navigation/useAppNavigation";
import { listenForAgentsDeepLinks } from "@/shared/deep-link";

/**
 * Subscribe to `buzz://agents` deep links and open the Agents library.
 *
 * Used by `scripts/verify-dmg-agent-visible.sh` so a live DMG proof can
 * navigate to the list without Accessibility or Playwright mocks.
 */
export function useAgentsDeepLinks(enabled = true) {
  const { goAgents } = useAppNavigation();

  React.useEffect(() => {
    if (!enabled) return;

    let cancelled = false;
    const unlistenPromise = listenForAgentsDeepLinks(() => {
      if (cancelled) return;
      void goAgents();
    });
    return () => {
      cancelled = true;
      void unlistenPromise.then((fn) => fn());
    };
  }, [enabled, goAgents]);
}
