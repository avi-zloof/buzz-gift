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

/** Relay URL baked into the web build or inferred from the page origin. */
export function defaultWebRelayWsUrl(): string {
  const configured = import.meta.env.VITE_DEFAULT_RELAY_URL?.trim();
  if (configured) {
    return configured;
  }
  return pageOriginRelayWsUrl();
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

export function getWebRelayHttpUrl(): string {
  return relayHttpUrlOverride ?? getWebRelayWsUrl().replace(/^ws/i, "http");
}

export function clearWebRelayOverrides(): void {
  relayWsUrlOverride = null;
  relayHttpUrlOverride = null;
}
