/** Shared web SSO session keys. Keep platform code off the onboarding feature. */
export const CONNECT_SSO_UNLOCK_STORAGE_KEY = "buzz-sso-session-unlock.v1";
export const CONNECT_SSO_DISPLAY_NAME_KEY = "buzz-sso-display-name.v1";

export function readSsoDisplayName(): string | null {
  if (typeof window === "undefined") {
    return null;
  }
  const value = window.localStorage.getItem(CONNECT_SSO_DISPLAY_NAME_KEY);
  return value && value.trim().length > 0 ? value.trim() : null;
}
