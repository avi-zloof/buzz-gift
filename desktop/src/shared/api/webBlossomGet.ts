import { getIdentity, signWebRelayEvent } from "@/shared/api/tauriIdentity";
import {
  getWebRelayHttpUrl,
  getWebRelayWsUrl,
} from "@/shared/platform/webRelayConfig";
import { isRelayDownloadable } from "@/shared/ui/markdown/mediaEntry";

const BLOSSOM_GET_KIND = 24242;

/** Matches desktop `MEDIA_GET_AUTH_EXPIRY_SECS` (server-scoped `t=get` token). */
export const MEDIA_GET_AUTH_EXPIRY_SECS = 600;

const AUTH_REFRESH_SKEW_SECS = 30;

export type SignBlossomGetAuth = (input: {
  kind: number;
  content: string;
  tags: string[][];
}) => Promise<unknown>;

export type WebFetchRelayMediaDeps = {
  fetch?: typeof globalThis.fetch;
  getRelayHttpUrl?: () => string;
  getRelayWsUrl?: () => string;
  nowSecs?: number;
  signEvent?: SignBlossomGetAuth;
};

type CachedGetAuth = {
  expiresAt: number;
  header: string;
};

let cachedGetAuth: CachedGetAuth | null = null;

/**
 * Host[:port] of a relay URL, matching the Rust `extract_server_authority`
 * used for Blossom `server` tags.
 */
export function extractServerAuthority(baseUrl: string): string | null {
  try {
    const host = new URL(baseUrl).host;
    return host || null;
  } catch {
    return null;
  }
}

/** URL-safe unpadded base64 of a signed Blossom auth event JSON. */
export function encodeBlossomAuthHeader(event: unknown): string {
  return btoa(JSON.stringify(event))
    .replaceAll("+", "-")
    .replaceAll("/", "_")
    .replace(/=+$/, "");
}

function relayWsUrl(deps: WebFetchRelayMediaDeps = {}): string {
  return deps.getRelayWsUrl?.() ?? getWebRelayWsUrl();
}

function relayHttpUrl(deps: WebFetchRelayMediaDeps = {}): string {
  return deps.getRelayHttpUrl?.() ?? getWebRelayHttpUrl();
}

/** Canonical HTTP origin of the configured web relay (not the Vite proxy base). */
export function webRelayCanonicalOrigin(
  deps: WebFetchRelayMediaDeps = {},
): string | null {
  try {
    return new URL(relayWsUrl(deps).replace(/^ws/i, "http")).origin;
  } catch {
    return null;
  }
}

/**
 * True when `url` is a same-relay `/media/` blob. Callers must not attach a
 * Blossom bearer token to any URL that fails this check.
 */
export function isWebRelayMediaUrl(
  url: string,
  deps: WebFetchRelayMediaDeps = {},
): boolean {
  return isRelayDownloadable(url, webRelayCanonicalOrigin(deps) ?? undefined);
}

/**
 * Fetch URL for a relay media blob.
 *
 * Cross-origin / production uses the event URL as-is. Vite's web-dev proxy
 * (`getWebRelayHttpUrl() === ""`) rewrites to a same-origin `/media/…` path.
 */
export function webRelayMediaFetchUrl(
  url: string,
  deps: WebFetchRelayMediaDeps = {},
): string {
  const fetchBase = relayHttpUrl(deps).replace(/\/+$/, "");
  if (!fetchBase) {
    const parsed = new URL(url);
    return `${parsed.pathname}${parsed.search}`;
  }
  return url;
}

/** Drop the cached `t=get` token (community switch / tests). */
export function resetWebBlossomGetAuth(): void {
  cachedGetAuth = null;
}

export async function signBlossomGetAuthHeader(
  expirySecs = MEDIA_GET_AUTH_EXPIRY_SECS,
  deps: WebFetchRelayMediaDeps = {},
): Promise<string> {
  const baseUrl = relayWsUrl(deps).replace(/^ws/i, "http");
  const server = extractServerAuthority(baseUrl);
  if (!server) {
    throw new Error("cannot derive server authority from relay URL");
  }
  const now = deps.nowSecs ?? Math.floor(Date.now() / 1000);
  const sign = deps.signEvent ?? signWebRelayEvent;
  const event = await sign({
    kind: BLOSSOM_GET_KIND,
    content: "Get buzz-media",
    tags: [
      ["t", "get"],
      ["expiration", String(now + expirySecs)],
      ["server", server],
    ],
  });
  return `Nostr ${encodeBlossomAuthHeader(event)}`;
}

async function mintCachedGetAuthHeader(
  deps: WebFetchRelayMediaDeps = {},
): Promise<string> {
  const now = deps.nowSecs ?? Math.floor(Date.now() / 1000);
  if (cachedGetAuth && cachedGetAuth.expiresAt - AUTH_REFRESH_SKEW_SECS > now) {
    return cachedGetAuth.header;
  }
  if (!deps.signEvent) {
    await getIdentity();
  }
  const header = await signBlossomGetAuthHeader(
    MEDIA_GET_AUTH_EXPIRY_SECS,
    deps,
  );
  cachedGetAuth = {
    expiresAt: now + MEDIA_GET_AUTH_EXPIRY_SECS,
    header,
  };
  return header;
}

/**
 * Authenticated GET of a same-relay `/media/` URL. Never attaches the token
 * to a third-party origin.
 */
export async function webFetchRelayMediaResponse(
  url: string,
  deps: WebFetchRelayMediaDeps = {},
): Promise<Response> {
  if (!isWebRelayMediaUrl(url, deps)) {
    throw new Error("Media fetch is only available for relay-hosted URLs");
  }
  const fetchImpl = deps.fetch ?? globalThis.fetch;
  const response = await fetchImpl(webRelayMediaFetchUrl(url, deps), {
    credentials: "omit",
    headers: {
      Authorization: await mintCachedGetAuthHeader(deps),
    },
  });
  if (!response.ok) {
    throw new Error(`Failed to fetch media: ${response.status}`);
  }
  return response;
}

export async function webFetchRelayMediaBytes(
  url: string,
  deps: WebFetchRelayMediaDeps = {},
): Promise<Uint8Array> {
  const response = await webFetchRelayMediaResponse(url, deps);
  return new Uint8Array(await response.arrayBuffer());
}

export async function webFetchRelayMediaBlob(
  url: string,
  deps: WebFetchRelayMediaDeps = {},
): Promise<Blob> {
  const response = await webFetchRelayMediaResponse(url, deps);
  return response.blob();
}
