import {
  CONNECT_SSO_COMPLETED_KEY,
  CONNECT_SSO_DISPLAY_NAME_KEY,
  CONNECT_SSO_UNLOCK_STORAGE_KEY,
} from "@/shared/platform/ssoSessionStorage";

export {
  CONNECT_SSO_COMPLETED_KEY,
  CONNECT_SSO_DISPLAY_NAME_KEY,
  CONNECT_SSO_LOGGED_OUT_KEY,
  CONNECT_SSO_UNLOCK_STORAGE_KEY,
  clearSsoCompleted,
  clearSsoLoggedOut,
  isSsoCompleted,
  isSsoLoggedOut,
  markSsoCompleted,
  markSsoLoggedOut,
  readSsoDisplayName,
  resolveSsoDisplayName,
} from "@/shared/platform/ssoSessionStorage";

/** Live Eitan community. Desktop POSTs `/connect/*` here (Tauri is not same-origin). */
export const DEFAULT_CONNECT_SSO_RELAY_WS_URL = "wss://buzz2.aviz.co.il";

export const BUZZ_SSO_LOGOUT_EVENT = "buzz:sso-logout";
export const BUZZ_SSO_AUTHENTICATED_EVENT = "buzz:sso-authenticated";
/** Show Connect without clearing the completed-session marker (desktop recovery). */
export const BUZZ_SSO_REAUTH_EVENT = "buzz:sso-reauth";

export type SsoLastLogin = {
  email: string;
  display_name?: string;
  pubkey: string;
};

const MACHINE_ONBOARDING_COMPLETION_PREFIX =
  "buzz-machine-onboarding-complete.v2";
const LEGACY_ONBOARDING_COMPLETION_PREFIX = "buzz-onboarding-complete.v1";

/** Pathname gate for the web-only `/connect` SSO page. */
export function isConnectSsoPath(pathname: string): boolean {
  return pathname === "/connect" || pathname === "/connect/";
}

export type ConnectSsoApiPath = "/connect/email" | "/connect/verify";
export type ConnectSsoTransport = "native" | "webview";

export type ConnectSsoJson = {
  ok?: boolean;
  error?: string;
  reused?: boolean;
  display_name?: string;
  redirect?: string;
  nsec?: string;
  pubkey?: string;
};

export type ConnectSsoNativeResult = {
  status: number;
  body: ConnectSsoJson;
};

/** Desktop POSTs `/connect/*` through Rust reqwest; web stays same-origin. */
export function connectSsoTransport(isWeb: boolean): ConnectSsoTransport {
  return isWeb ? "webview" : "native";
}

export function connectSsoRequestPlan(
  path: ConnectSsoApiPath,
  options: { isWebClient: boolean; relayUrl: string },
): { transport: ConnectSsoTransport; url: string } {
  return {
    transport: connectSsoTransport(options.isWebClient),
    url: connectSsoApiUrl(path, {
      sameOrigin: options.isWebClient,
      relayUrl: options.relayUrl,
    }),
  };
}

export function isConnectSsoWebviewFetchFailure(message: string): boolean {
  const normalized = message.trim().toLowerCase();
  return (
    normalized === "load failed" ||
    normalized === "failed to fetch" ||
    normalized === "network request failed" ||
    normalized.startsWith("networkerror")
  );
}

/** Map HTTP/JSON/webview failures onto the existing SSO copy. Never surface CORS. */
export function connectSsoUserFacingError(
  cause: unknown,
  fallback: string,
): string {
  const message =
    typeof cause === "string"
      ? cause
      : cause instanceof Error
        ? cause.message
        : "";
  const trimmed = message.trim();
  if (!trimmed || isConnectSsoWebviewFetchFailure(trimmed)) {
    return fallback;
  }
  return trimmed;
}

export function connectSsoWebAppVersion(env: {
  VITE_APP_VERSION?: string;
}): string {
  return env.VITE_APP_VERSION?.trim() || "0.6.8";
}

export function connectSsoFooterText(
  version: string | null,
  ip: string | null,
): string {
  const ver = version?.trim();
  if (!ver) {
    return "";
  }
  const labeled = ver.startsWith("v") ? ver : `v${ver}`;
  const egress = ip?.trim();
  if (!egress) {
    return labeled;
  }
  return `${labeled} · ${egress}`;
}

export function parseConnectSsoPublicIp(raw: string): string | null {
  const trimmed = raw.trim();
  if (!trimmed) {
    return null;
  }
  try {
    const parsed = JSON.parse(trimmed) as { ip?: unknown };
    if (typeof parsed.ip === "string") {
      return parseConnectSsoPublicIp(parsed.ip);
    }
  } catch {
    // Plain-text IPv4/IPv6 from the native command or ipify.
  }
  if (/^[0-9a-fA-F:.]+$/.test(trimmed) && trimmed.length <= 45) {
    return trimmed;
  }
  return null;
}

export type DesktopConnectSsoGateInput = {
  isWebClient: boolean;
  isE2e: boolean;
  e2eForceSso?: boolean;
  loggedOut?: boolean;
  identityStorage?: string | null;
  identityLost?: boolean;
  identityLocked?: boolean;
  identityResetFailed?: boolean;
  /**
   * True only after work-email / code verify wrote an SSO session.
   * A boot-generated key, community list, or locked keyring is not this.
   */
  hasSsoSession?: boolean;
};

/** Completed work-email SSO is the only desktop session that skips Connect. */
export function hasCompletedDesktopSsoSession(input: {
  hasSsoSession?: boolean;
}): boolean {
  return Boolean(input.hasSsoSession);
}

function normalizePubkeyHex(pubkey: string | null | undefined): string | null {
  const trimmed = pubkey?.trim().toLowerCase();
  return trimmed && trimmed.length > 0 ? trimmed : null;
}

/** Stamp machine onboarding complete for a desktop SSO identity. */
export function stampDesktopSsoMachineOnboarding(pubkey: string): void {
  if (typeof window === "undefined") {
    return;
  }
  const normalized = normalizePubkeyHex(pubkey);
  if (!normalized) {
    return;
  }
  window.localStorage.setItem(
    `${MACHINE_ONBOARDING_COMPLETION_PREFIX}:${normalized}`,
    "true",
  );
  window.localStorage.setItem(
    `${LEGACY_ONBOARDING_COMPLETION_PREFIX}:${normalized}`,
    "true",
  );
}

/**
 * Eitan desktop skips Block identity onboarding when work-email SSO already
 * owns the Application Support identity.key. A mismatched sso-last-login
 * pubkey means the on-disk key is not the SSO identity — recover via SSO.
 */
export function desktopSsoVouchesMachineOnboarding(input: {
  isWebClient: boolean;
  hasSsoSession?: boolean;
  identityStorage?: string | null;
  currentPubkey?: string | null;
  ssoLastLoginPubkey?: string | null;
}): boolean {
  if (input.isWebClient) {
    return false;
  }
  if (!hasCompletedDesktopSsoSession(input)) {
    return false;
  }
  if (input.identityStorage !== "local-file") {
    return false;
  }
  const pubkey = normalizePubkeyHex(input.currentPubkey);
  if (!pubkey) {
    return false;
  }
  const lastLoginPubkey = normalizePubkeyHex(input.ssoLastLoginPubkey);
  if (lastLoginPubkey && lastLoginPubkey !== pubkey) {
    return false;
  }
  return true;
}

/** Desktop recovery: show Connect without treating it as an explicit sign-out. */
export function requestDesktopSsoReauth(): void {
  if (typeof window === "undefined") {
    return;
  }
  window.dispatchEvent(new Event(BUZZ_SSO_REAUTH_EVENT));
}

/**
 * Desktop login gate. Web keeps the `/connect` pathname gate.
 *
 * Work-email SSO is the default for every desktop launch. Skip Connect only
 * when a completed SSO session is still usable. Lost or locked identity
 * recovers through email/code even if a WebKit SSO marker survived.
 * Reset-failed is a pending wipe sentinel — do not SSO there, or verify
 * would import a key the next boot then deletes.
 */
export function shouldShowDesktopConnectSso(
  input: DesktopConnectSsoGateInput,
): boolean {
  if (input.isWebClient) {
    return false;
  }
  if (input.identityResetFailed) {
    return false;
  }
  if (input.e2eForceSso || input.loggedOut) {
    return true;
  }
  if (input.isE2e) {
    return false;
  }
  if (input.identityLost || input.identityLocked) {
    return true;
  }
  if (hasCompletedDesktopSsoSession(input)) {
    return false;
  }
  return true;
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
  window.localStorage.removeItem(CONNECT_SSO_COMPLETED_KEY);
  window.sessionStorage.removeItem(CONNECT_SSO_UNLOCK_STORAGE_KEY);
}
