/** Pathname gate for the web-only `/connect` SSO page. */
export function isConnectSsoPath(pathname: string): boolean {
  return pathname === "/connect" || pathname === "/connect/";
}

export type ConnectSsoStage = "email" | "code";

export const CONNECT_SSO_UNLOCK_STORAGE_KEY = "buzz-sso-session-unlock.v1";
export const CONNECT_SSO_CODE_LENGTH = 6;

export function connectSsoSubmitLabel(stage: ConnectSsoStage): string {
  return stage === "email" ? "Send code" : "Verify";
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
