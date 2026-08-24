/** Shared SSO session keys. Keep platform code off the onboarding feature. */
export const CONNECT_SSO_UNLOCK_STORAGE_KEY = "buzz-sso-session-unlock.v1";
export const CONNECT_SSO_DISPLAY_NAME_KEY = "buzz-sso-display-name.v1";
export const CONNECT_SSO_LOGGED_OUT_KEY = "buzz-sso-logged-out.v1";
/** Set only after work-email / code verify succeeds. */
export const CONNECT_SSO_COMPLETED_KEY = "buzz-sso-completed.v1";

export function readSsoDisplayName(): string | null {
  if (typeof window === "undefined") {
    return null;
  }
  const value = window.localStorage.getItem(CONNECT_SSO_DISPLAY_NAME_KEY);
  return value && value.trim().length > 0 ? value.trim() : null;
}

export function isSsoLoggedOut(): boolean {
  if (typeof window === "undefined") {
    return false;
  }
  return window.localStorage.getItem(CONNECT_SSO_LOGGED_OUT_KEY) === "1";
}

export function markSsoLoggedOut(): void {
  if (typeof window === "undefined") {
    return;
  }
  window.localStorage.setItem(CONNECT_SSO_LOGGED_OUT_KEY, "1");
}

export function clearSsoLoggedOut(): void {
  if (typeof window === "undefined") {
    return;
  }
  window.localStorage.removeItem(CONNECT_SSO_LOGGED_OUT_KEY);
}

export function isSsoCompleted(): boolean {
  if (typeof window === "undefined") {
    return false;
  }
  return window.localStorage.getItem(CONNECT_SSO_COMPLETED_KEY) === "1";
}

export function markSsoCompleted(): void {
  if (typeof window === "undefined") {
    return;
  }
  window.localStorage.setItem(CONNECT_SSO_COMPLETED_KEY, "1");
}

export function clearSsoCompleted(): void {
  if (typeof window === "undefined") {
    return;
  }
  window.localStorage.removeItem(CONNECT_SSO_COMPLETED_KEY);
}

/** Prefer a real work-email name over a generated npub truncation. */
export function resolveSsoDisplayName(
  profileName?: string | null,
  fallbackName?: string | null,
  ssoName?: string | null,
): string {
  const profile = profileName?.trim() ?? "";
  const fallback = fallbackName?.trim() ?? "";
  const sso = ssoName?.trim() ?? "";
  if (profile && !/^npub1/i.test(profile)) {
    return profile;
  }
  if (sso) {
    return sso;
  }
  return profile || fallback || "Current identity";
}
