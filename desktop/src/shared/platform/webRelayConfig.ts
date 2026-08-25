import { shouldAutoConnectDefaultRelay } from "@/features/communities/communityStorage";
import { isWebClient } from "@/shared/platform/runtime";

let relayWsUrlOverride: string | null = null;

/** Loopback hosts — Vite preview/dev, never a public Atlas/live relay. */
export function isLoopbackHostname(hostname: string): boolean {
  const host = hostname.toLowerCase().replace(/^\[|\]$/g, "");
  return (
    host === "localhost" ||
    host === "127.0.0.1" ||
    host === "::1" ||
    host === "0.0.0.0"
  );
}

function hostnameFromRelayUrl(url: string): string | null {
  try {
    const http = url.replace(/^wss:/i, "https:").replace(/^ws:/i, "http:");
    return new URL(http).hostname;
  } catch {
    return null;
  }
}

function pageOriginRelayWsUrl(): string {
  if (typeof window === "undefined") {
    return "ws://localhost:3000";
  }
  const protocol = window.location.protocol === "https:" ? "wss:" : "ws:";
  return `${protocol}//${window.location.host}`;
}

/**
 * Prefer the page host when the SPA is served from a real relay (Atlas
 * preview, live). The baked `VITE_DEFAULT_RELAY_URL` is only for local Vite
 * (`localhost` / `127.0.0.1`), where the page is not the tenant.
 */
export function resolveDefaultWebRelayWsUrl(
  configured: string | undefined,
  pageWsUrl: string,
): string {
  const pageHost = hostnameFromRelayUrl(pageWsUrl);
  if (pageHost && !isLoopbackHostname(pageHost)) {
    return pageWsUrl;
  }
  const trimmed = configured?.trim();
  if (trimmed) {
    return trimmed;
  }
  return pageWsUrl;
}

/**
 * Active web relay. A stored community that is only the baked lab default
 * (auto-connect leftover) is remapped to the page host on public origins so
 * NIP-98 `u` tags match `/query` on Atlas preview hosts.
 */
export function resolveActiveWebRelayWsUrl(options: {
  configuredDefault?: string;
  pageWsUrl: string;
  storedOverride?: string | null;
}): string {
  const defaultUrl = resolveDefaultWebRelayWsUrl(
    options.configuredDefault,
    options.pageWsUrl,
  );
  const stored = options.storedOverride ?? null;
  if (!stored) {
    return defaultUrl;
  }
  const configured = options.configuredDefault?.trim();
  const pageHost = hostnameFromRelayUrl(options.pageWsUrl);
  if (configured && pageHost && !isLoopbackHostname(pageHost)) {
    const storedHost = hostnameFromRelayUrl(stored);
    const configuredHost = hostnameFromRelayUrl(configured);
    if (
      storedHost &&
      configuredHost &&
      storedHost === configuredHost &&
      storedHost !== pageHost
    ) {
      return options.pageWsUrl;
    }
  }
  return stored;
}

/** True when the web build bakes in an explicit default relay (not page-origin fallback). */
export function hasConfiguredWebDefaultRelay(): boolean {
  return Boolean(import.meta.env.VITE_DEFAULT_RELAY_URL?.trim());
}

/** Relay URL baked into the web build or inferred from the page origin. */
export function defaultWebRelayWsUrl(): string {
  return resolveDefaultWebRelayWsUrl(
    import.meta.env.VITE_DEFAULT_RELAY_URL,
    pageOriginRelayWsUrl(),
  );
}

/** Web builds with a configured remote relay auto-join on first community setup. */
export function shouldAutoConnectWebDefaultRelay(): boolean {
  if (!isWebClient() || !hasConfiguredWebDefaultRelay()) {
    return false;
  }
  return shouldAutoConnectDefaultRelay(defaultWebRelayWsUrl());
}

export function setWebRelayOverrides(relayUrl: string): void {
  if (!isWebClient()) {
    return;
  }
  relayWsUrlOverride = relayUrl;
}

export function getWebRelayWsUrl(): string {
  return resolveActiveWebRelayWsUrl({
    configuredDefault: import.meta.env.VITE_DEFAULT_RELAY_URL,
    pageWsUrl: pageOriginRelayWsUrl(),
    storedOverride: relayWsUrlOverride,
  });
}

function canonicalOrigin(url: string): string | null {
  try {
    return new URL(url).origin;
  } catch {
    return null;
  }
}

/** When true, cross-origin web builds fetch relay HTTP via Vite's dev/preview proxy. */
function shouldUseViteRelayHttpProxy(): boolean {
  const flag =
    import.meta.env?.VITE_WEB_RELAY_HTTP_PROXY?.trim().toLowerCase() ?? "";
  return flag === "1" || flag === "true" || flag === "yes";
}

/**
 * HTTP base URL for relay fetch in the browser.
 *
 * Same-origin (app served from the relay host) uses the relay URL directly.
 * Cross-origin defaults to the absolute relay URL (CORS) so preview/production
 * work without Vite proxying. Opt in to the proxy with
 * `VITE_WEB_RELAY_HTTP_PROXY=true`.
 */
export function resolveWebRelayHttpFetchUrl(
  relayHttp: string,
  pageOrigin: string,
  preferViteProxy = shouldUseViteRelayHttpProxy(),
): string {
  const relayOrigin = canonicalOrigin(relayHttp);
  if (relayOrigin && relayOrigin === pageOrigin) {
    return relayHttp;
  }
  // Vite's /query proxy exists only on localhost preview/dev. On a public
  // host the empty base would hit this origin while NIP-98 still signed the
  // baked tenant (URL mismatch on Atlas preview).
  const pageHost = hostnameFromRelayUrl(pageOrigin);
  if (preferViteProxy && pageHost && isLoopbackHostname(pageHost)) {
    return "";
  }
  return relayHttp;
}

export function getWebRelayHttpUrl(): string {
  const relayHttp = getWebRelayWsUrl().replace(/^ws/i, "http");
  if (typeof window === "undefined" || !isWebClient()) {
    return relayHttp;
  }
  return resolveWebRelayHttpFetchUrl(relayHttp, window.location.origin);
}

export function clearWebRelayOverrides(): void {
  relayWsUrlOverride = null;
}
