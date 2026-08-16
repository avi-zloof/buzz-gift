import {
  CONNECT_SSO_DISPLAY_NAME_KEY,
  CONNECT_SSO_UNLOCK_STORAGE_KEY,
} from "@/shared/platform/ssoSessionStorage";

export {
  CONNECT_SSO_DISPLAY_NAME_KEY,
  CONNECT_SSO_LOGGED_OUT_KEY,
  CONNECT_SSO_UNLOCK_STORAGE_KEY,
  clearSsoLoggedOut,
  isSsoLoggedOut,
  markSsoLoggedOut,
  readSsoDisplayName,
  resolveSsoDisplayName,
} from "@/shared/platform/ssoSessionStorage";

/** Live Eitan community. Desktop POSTs `/connect/*` here (Tauri is not same-origin). */
export const DEFAULT_CONNECT_SSO_RELAY_WS_URL = "wss://buzz2.aviz.co.il";

export const BUZZ_SSO_LOGOUT_EVENT = "buzz:sso-logout";
export const BUZZ_SSO_AUTHENTICATED_EVENT = "buzz:sso-authenticated";

/** Pathname gate for the web-only `/connect` SSO page. */
export function isConnectSsoPath(pathname: string): boolean {
  return pathname === "/connect" || pathname === "/connect/";
}

export type ConnectSsoApiPath = "/connect/email" | "/connect/verify";

export type DesktopConnectSsoGateInput = {
  isWebClient: boolean;
  isE2e: boolean;
  e2eForceSso?: boolean;
  loggedOut?: boolean;
  identityStorage?: string | null;
  identityLost?: boolean;
  identityLocked?: boolean;
  identityResetFailed?: boolean;
};

/**
 * Desktop first-run / session-end gate. Web keeps the `/connect` pathname
 * gate — this helper must stay false for `MODE=web`.
 */
export function shouldShowDesktopConnectSso(
  input: DesktopConnectSsoGateInput,
): boolean {
  if (input.isWebClient) {
    return false;
  }
  if (input.identityResetFailed || input.identityLocked) {
    return false;
  }
  if (input.e2eForceSso || input.loggedOut) {
    return true;
  }
  if (input.isE2e) {
    return false;
  }
  if (input.identityLost) {
    return true;
  }
  return input.identityStorage === "ephemeral";
}

/** Fold `ws(s)://` to `http(s)://` so `/connect/*` hits the relay HTTP surface. */
export function connectSsoHttpOrigin(relayUrl: string): string {
  const trimmed = relayUrl.trim();
  try {
    const parsed = new URL(trimmed);
    if (!parsed.hostname) {
      return trimmed;
    }
    const scheme =
      parsed.protocol === "wss:"
        ? "https:"
        : parsed.protocol === "ws:"
          ? "http:"
          : parsed.protocol || "https:";
    return `${scheme}//${parsed.host}`;
  } catch {
    return trimmed;
  }
}

export function defaultConnectSsoRelayWsUrl(): string {
  const configured = import.meta.env.VITE_DEFAULT_RELAY_URL?.trim();
  return configured || DEFAULT_CONNECT_SSO_RELAY_WS_URL;
}

/**
 * Web (same origin as the relay) uses relative `/connect/*`.
 * Desktop Tauri must POST to the relay host — the webview origin is not buzz2.
 */
export function connectSsoApiUrl(
  path: ConnectSsoApiPath,
  options: { sameOrigin: boolean; relayUrl: string },
): string {
  if (options.sameOrigin) {
    return path;
  }
  return `${connectSsoHttpOrigin(options.relayUrl)}${path}`;
}

export type ConnectSsoStage = "email" | "code";

export const CONNECT_SSO_CODE_LENGTH = 6;
export const CONNECT_SSO_CODE_TTL_MS = 10 * 60 * 1000;
/** Generic placeholder — never a real mailbox (iCloud/Safari will copy it). */
export const CONNECT_SSO_EMAIL_PLACEHOLDER = "you@company.com";

export function connectSsoSubmitLabel(stage: ConnectSsoStage): string {
  return stage === "email" ? "Send code" : "Verify";
}

export function connectSsoDocumentTitle(pathname: string): string {
  return isConnectSsoPath(pathname) ? "Buzz · Connect" : "Buzz";
}

export function normalizeConnectCode(input: string): string {
  return input.replace(/\D/g, "").slice(0, CONNECT_SSO_CODE_LENGTH);
}

export function isCompleteConnectCode(code: string): boolean {
  return new RegExp(`^\\d{${CONNECT_SSO_CODE_LENGTH}}$`).test(code);
}

export function applyConnectCodeInput(input: string): {
  code: string;
  autoSubmit: boolean;
} {
  const code = normalizeConnectCode(input);
  return { code, autoSubmit: isCompleteConnectCode(code) };
}

export function connectSsoAdvanceToCode(): ConnectSsoStage {
  return "code";
}

export function formatConnectCodeExpiry(remainingMs: number): string {
  if (remainingMs <= 0) {
    return "Code expired. Resend a new one.";
  }
  const totalSeconds = Math.ceil(remainingMs / 1000);
  const minutes = Math.floor(totalSeconds / 60);
  const seconds = totalSeconds % 60;
  if (minutes <= 0) {
    return `Code expires in ${seconds}s`;
  }
  return `Code expires in ${minutes}m ${String(seconds).padStart(2, "0")}s`;
}

export function persistSsoUnlockSecret(passphrase: string): void {
  window.localStorage.setItem(CONNECT_SSO_UNLOCK_STORAGE_KEY, passphrase);
  window.sessionStorage.removeItem(CONNECT_SSO_UNLOCK_STORAGE_KEY);
}

export function readSsoUnlockSecret(): string | null {
  return (
    window.localStorage.getItem(CONNECT_SSO_UNLOCK_STORAGE_KEY) ??
    window.sessionStorage.getItem(CONNECT_SSO_UNLOCK_STORAGE_KEY)
  );
}

export function persistSsoDisplayName(displayName: string): void {
  const trimmed = displayName.trim();
  if (!trimmed) {
    return;
  }
  window.localStorage.setItem(CONNECT_SSO_DISPLAY_NAME_KEY, trimmed);
}

export function clearSsoSession(): void {
  window.localStorage.removeItem(CONNECT_SSO_UNLOCK_STORAGE_KEY);
  window.localStorage.removeItem(CONNECT_SSO_DISPLAY_NAME_KEY);
  window.sessionStorage.removeItem(CONNECT_SSO_UNLOCK_STORAGE_KEY);
}
