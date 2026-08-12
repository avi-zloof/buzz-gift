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

export function getWebRelayHttpUrl(): string {
  const relayHttp =
    relayHttpUrlOverride ?? getWebRelayWsUrl().replace(/^ws/i, "http");
  if (typeof window === "undefined" || !isWebClient()) {
    return relayHttp;
  }
  const pageOrigin = window.location.origin;
  const relayOrigin = canonicalOrigin(relayHttp);
  if (relayOrigin && relayOrigin === pageOrigin) {
    return relayHttp;
  }
  // Dev/preview on a different origin than the relay: use Vite's proxied bridge.
  return "";
}

export function clearWebRelayOverrides(): void {
  relayWsUrlOverride = null;
  relayHttpUrlOverride = null;
}
