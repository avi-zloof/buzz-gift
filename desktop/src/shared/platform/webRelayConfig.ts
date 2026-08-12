import { shouldAutoConnectDefaultRelay } from "@/features/communities/communityStorage";
import { isWebClient } from "@/shared/platform/runtime";

let relayWsUrlOverride: string | null = null;
let relayHttpUrlOverride: string | null = null;

function pageOriginRelayWsUrl(): string {
  if (typeof window === "undefined") {
    return "ws://localhost:3000";
  }
  const protocol = window.location.protocol === "https:" ? "wss:" : "ws:";
  return `${protocol}//${window.location.host}`;
}

/** True when the web build bakes in an explicit default relay (not page-origin fallback). */
export function hasConfiguredWebDefaultRelay(): boolean {
  return Boolean(import.meta.env.VITE_DEFAULT_RELAY_URL?.trim());
}

/** Relay URL baked into the web build or inferred from the page origin. */
export function defaultWebRelayWsUrl(): string {
  const configured = import.meta.env.VITE_DEFAULT_RELAY_URL?.trim();
  if (configured) {
    return configured;
  }
  return pageOriginRelayWsUrl();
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
  relayHttpUrlOverride = relayUrl.replace(/^ws/i, "http");
}

export function getWebRelayWsUrl(): string {
  return relayWsUrlOverride ?? defaultWebRelayWsUrl();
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
  if (preferViteProxy) {
    return "";
  }
  return relayHttp;
}

export function getWebRelayHttpUrl(): string {
  const relayHttp =
    relayHttpUrlOverride ?? getWebRelayWsUrl().replace(/^ws/i, "http");
  if (typeof window === "undefined" || !isWebClient()) {
    return relayHttp;
  }
  return resolveWebRelayHttpFetchUrl(relayHttp, window.location.origin);
}

export function clearWebRelayOverrides(): void {
  relayWsUrlOverride = null;
  relayHttpUrlOverride = null;
}
