import {
  isWebRelayMediaUrl,
  resetWebBlossomGetAuth,
  webFetchRelayMediaBlob,
  type WebFetchRelayMediaDeps,
} from "@/shared/api/webBlossomGet";
import { isWebClient } from "@/shared/platform/runtime";

const blobUrls = new Map<string, string>();
const inflight = new Map<string, Promise<string>>();

/**
 * True when a web `<img src>` cannot load `url` without a Blossom `t=get`
 * header. Desktop uses the localhost media proxy instead.
 */
export function needsWebAuthedMediaSrc(url: string | undefined): boolean {
  if (!url || !isWebClient()) return false;
  if (url.startsWith("blob:") || url.startsWith("data:")) return false;
  return isWebRelayMediaUrl(url);
}

export function peekWebMediaBlobUrl(url: string): string | undefined {
  return blobUrls.get(url);
}

/**
 * Resolve a relay `/media/` URL to a same-origin `blob:` URL so `<img>` can
 * display it. Off-relay and already-local URLs pass through.
 *
 * Desktop callers should use {@link needsWebAuthedMediaSrc} (or the hook)
 * rather than this helper: signing is web-only.
 */
export async function resolveWebAuthedMediaSrc(
  url: string,
  deps: WebFetchRelayMediaDeps = {},
): Promise<string> {
  if (!isWebRelayMediaUrl(url, deps)) {
    return url;
  }
  const cached = blobUrls.get(url);
  if (cached) return cached;
  const pending = inflight.get(url);
  if (pending) return pending;

  const promise = webFetchRelayMediaBlob(url, deps)
    .then((blob) => {
      const objectUrl = URL.createObjectURL(blob);
      blobUrls.set(url, objectUrl);
      return objectUrl;
    })
    .finally(() => {
      inflight.delete(url);
    });
  inflight.set(url, promise);
  return promise;
}

/**
 * Revoke blob URLs and drop the cached `t=get` token. Must run on community
 * switch so the next relay cannot reuse prior-community object URLs.
 */
export function resetWebMediaBlobCache(): void {
  for (const objectUrl of blobUrls.values()) {
    URL.revokeObjectURL(objectUrl);
  }
  blobUrls.clear();
  inflight.clear();
  resetWebBlossomGetAuth();
}
