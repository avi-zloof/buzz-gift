import * as React from "react";

import {
  needsWebAuthedMediaSrc,
  peekWebMediaBlobUrl,
  resolveWebAuthedMediaSrc,
} from "@/shared/lib/webAuthedMedia";

/**
 * Web `<img src>` helper: relay `/media/` URLs become `blob:` URLs after an
 * authenticated Blossom GET. Until that fetch lands, returns `undefined` so
 * the browser never requests the https URL unauthenticated (broken-image
 * icon). Desktop and off-relay URLs pass through unchanged.
 */
export function useWebAuthedMediaSrc(
  url: string | undefined,
): string | undefined {
  const [src, setSrc] = React.useState<string | undefined>(() => {
    if (!url) return undefined;
    if (!needsWebAuthedMediaSrc(url)) return url;
    return peekWebMediaBlobUrl(url);
  });

  React.useEffect(() => {
    if (!url) {
      setSrc(undefined);
      return;
    }
    if (!needsWebAuthedMediaSrc(url)) {
      setSrc(url);
      return;
    }
    const cached = peekWebMediaBlobUrl(url);
    if (cached) {
      setSrc(cached);
      return;
    }
    let cancelled = false;
    setSrc(undefined);
    void resolveWebAuthedMediaSrc(url)
      .then((resolved) => {
        if (!cancelled) setSrc(resolved);
      })
      .catch(() => {
        if (!cancelled) setSrc(undefined);
      });
    return () => {
      cancelled = true;
    };
  }, [url]);

  return src;
}
