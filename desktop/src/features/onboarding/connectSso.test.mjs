import assert from "node:assert/strict";
import test from "node:test";

import {
  applyConnectCodeInput,
  CONNECT_SSO_EMAIL_PLACEHOLDER,
  connectSsoAdvanceToCode,
  connectSsoApiUrl,
  connectSsoDocumentTitle,
  connectSsoFooterText,
  connectSsoHttpOrigin,
  connectSsoRequestPlan,
  connectSsoSubmitLabel,
  connectSsoTransport,
  connectSsoUserFacingError,
  connectSsoWebAppVersion,
  DEFAULT_CONNECT_SSO_RELAY_WS_URL,
  desktopSsoVouchesMachineOnboarding,
  formatConnectCodeExpiry,
  hasCompletedDesktopSsoSession,
  isCompleteConnectCode,
  isConnectSsoPath,
  isConnectSsoWebviewFetchFailure,
  normalizeConnectCode,
  parseConnectSsoPublicIp,
  resolveSsoDisplayName,
  shouldShowDesktopConnectSso,
  stampDesktopSsoMachineOnboarding,
} from "./connectSso.ts";

function createMemoryStorage(initial = {}) {
  const values = new Map(Object.entries(initial));
  return {
    getItem: (key) => values.get(key) ?? null,
    setItem: (key, value) => values.set(key, String(value)),
    removeItem: (key) => values.delete(key),
    clear: () => values.clear(),
    key: (index) => Array.from(values.keys())[index] ?? null,
    get length() {
      return values.size;
    },
  };
}

test("pathname_gate_is_connect_only", () => {
  assert.equal(isConnectSsoPath("/connect"), true);
  assert.equal(isConnectSsoPath("/connect/"), true);
  assert.equal(isConnectSsoPath("/app"), false);
  assert.equal(isConnectSsoPath("/app/"), false);
  assert.equal(isConnectSsoPath("/app/connect"), false);
  assert.equal(isConnectSsoPath("/connect/email"), false);
});

test("form_starts_on_email_then_advances_to_code", () => {
  const stage = "email";
  assert.equal(connectSsoSubmitLabel(stage), "Send code");
  const next = connectSsoAdvanceToCode();
  assert.equal(next, "code");
  assert.equal(connectSsoSubmitLabel(next), "Verify");
});

test("code_input_strips_non_digits_and_autosubmits_at_six", () => {
  assert.equal(normalizeConnectCode("12a-3"), "123");
  assert.equal(isCompleteConnectCode("123"), false);
  assert.equal(isCompleteConnectCode("123456"), true);
  const partial = applyConnectCodeInput("12x345");
  assert.deepEqual(partial, { code: "12345", autoSubmit: false });
  const complete = applyConnectCodeInput(" 04-21-99 ");
  assert.deepEqual(complete, { code: "042199", autoSubmit: true });
});

test("tab_title_is_buzz_or_connect_not_emoji", () => {
  assert.equal(connectSsoDocumentTitle("/connect"), "Buzz · Connect");
  assert.equal(connectSsoDocumentTitle("/"), "Buzz");
  assert.equal(
    connectSsoDocumentTitle("/channels/general").includes("🐴"),
    false,
  );
});

test("email_placeholder_is_not_a_real_mailbox", () => {
  assert.equal(
    CONNECT_SSO_EMAIL_PLACEHOLDER.includes("eitanmedical.com"),
    false,
  );
  assert.equal(CONNECT_SSO_EMAIL_PLACEHOLDER.includes("avi.zloof"), false);
  assert.match(CONNECT_SSO_EMAIL_PLACEHOLDER, /@company\.com$/);
});

test("code_expiry_copy_is_visible", () => {
  assert.equal(formatConnectCodeExpiry(0), "Code expired. Resend a new one.");
  assert.equal(formatConnectCodeExpiry(45_000), "Code expires in 45s");
  assert.equal(formatConnectCodeExpiry(125_000), "Code expires in 2m 05s");
});

test("connect_http_origin_folds_wss_to_https", () => {
  assert.equal(
    connectSsoHttpOrigin("wss://buzz2.aviz.co.il"),
    "https://buzz2.aviz.co.il",
  );
  assert.equal(
    connectSsoHttpOrigin("https://buzz2.aviz.co.il/"),
    "https://buzz2.aviz.co.il",
  );
  assert.equal(
    connectSsoHttpOrigin("ws://localhost:3000"),
    "http://localhost:3000",
  );
  assert.equal(DEFAULT_CONNECT_SSO_RELAY_WS_URL, "wss://buzz2.aviz.co.il");
});

test("desktop_connect_urls_are_absolute_web_stays_relative", () => {
  assert.equal(
    connectSsoApiUrl("/connect/email", {
      sameOrigin: true,
      relayUrl: "wss://buzz2.aviz.co.il",
    }),
    "/connect/email",
  );
  assert.equal(
    connectSsoApiUrl("/connect/verify", {
      sameOrigin: false,
      relayUrl: "wss://buzz2.aviz.co.il",
    }),
    "https://buzz2.aviz.co.il/connect/verify",
  );
});

test("desktop_uses_native_http_web_stays_same_origin", () => {
  assert.equal(connectSsoTransport(true), "webview");
  assert.equal(connectSsoTransport(false), "native");
  assert.deepEqual(
    connectSsoRequestPlan("/connect/email", {
      isWebClient: true,
      relayUrl: "wss://buzz2.aviz.co.il",
    }),
    { transport: "webview", url: "/connect/email" },
  );
  assert.deepEqual(
    connectSsoRequestPlan("/connect/verify", {
      isWebClient: false,
      relayUrl: "wss://buzz2.aviz.co.il",
    }),
    {
      transport: "native",
      url: "https://buzz2.aviz.co.il/connect/verify",
    },
  );
});

test("webview_cors_load_failed_maps_to_existing_copy", () => {
  assert.equal(isConnectSsoWebviewFetchFailure("Load failed"), true);
  assert.equal(isConnectSsoWebviewFetchFailure("Failed to fetch"), true);
  assert.equal(
    connectSsoUserFacingError(
      new TypeError("Load failed"),
      "Could not send code",
    ),
    "Could not send code",
  );
  assert.equal(
    connectSsoUserFacingError("Wrong code", "Could not send code"),
    "Wrong code",
  );
  assert.equal(
    connectSsoUserFacingError(
      new Error("Enter a valid work email"),
      "Could not send code",
    ),
    "Enter a valid work email",
  );
});

test("sso_footer_shows_version_and_egress_ip", () => {
  assert.equal(connectSsoWebAppVersion({}), "0.6.8");
  assert.equal(connectSsoWebAppVersion({ VITE_APP_VERSION: "0.6.8" }), "0.6.8");
  assert.equal(connectSsoFooterText(null, "203.0.113.10"), "");
  assert.equal(connectSsoFooterText("0.6.8", null), "v0.6.8");
  assert.equal(
    connectSsoFooterText("0.6.8", "203.0.113.10"),
    "v0.6.8 · 203.0.113.10",
  );
  assert.equal(parseConnectSsoPublicIp("203.0.113.10\n"), "203.0.113.10");
  assert.equal(
    parseConnectSsoPublicIp('{"ip":"203.0.113.10"}'),
    "203.0.113.10",
  );
  assert.equal(parseConnectSsoPublicIp("not-an-ip"), null);
});

test("desktop_sso_is_required_until_work_email_session", () => {
  assert.equal(
    shouldShowDesktopConnectSso({
      isWebClient: true,
      isE2e: false,
      identityStorage: "ephemeral",
    }),
    false,
  );
  assert.equal(
    shouldShowDesktopConnectSso({
      isWebClient: false,
      isE2e: false,
      identityStorage: "ephemeral",
    }),
    true,
  );
  assert.equal(
    shouldShowDesktopConnectSso({
      isWebClient: false,
      isE2e: false,
      identityStorage: "system-keyring",
    }),
    true,
  );
  assert.equal(
    shouldShowDesktopConnectSso({
      isWebClient: false,
      isE2e: false,
      identityStorage: "local-file",
    }),
    true,
  );
  // A leftover community from nsec onboarding is not work-email SSO.
  assert.equal(
    shouldShowDesktopConnectSso({
      isWebClient: false,
      isE2e: false,
      identityStorage: "system-keyring",
    }),
    true,
  );
  assert.equal(
    shouldShowDesktopConnectSso({
      isWebClient: false,
      isE2e: false,
      identityStorage: "system-keyring",
      hasSsoSession: true,
    }),
    false,
  );
  assert.equal(
    shouldShowDesktopConnectSso({
      isWebClient: false,
      isE2e: false,
      identityStorage: "system-keyring",
      hasSsoSession: true,
      loggedOut: true,
    }),
    true,
  );
  assert.equal(
    shouldShowDesktopConnectSso({
      isWebClient: false,
      isE2e: true,
      identityStorage: "ephemeral",
    }),
    false,
  );
  assert.equal(
    shouldShowDesktopConnectSso({
      isWebClient: false,
      isE2e: true,
      e2eForceSso: true,
    }),
    true,
  );
  assert.equal(
    shouldShowDesktopConnectSso({
      isWebClient: false,
      isE2e: false,
      identityLost: true,
      identityStorage: "ephemeral",
    }),
    true,
  );
  assert.equal(
    shouldShowDesktopConnectSso({
      isWebClient: false,
      isE2e: false,
      identityLocked: true,
      identityStorage: "system-keyring",
    }),
    true,
  );
  assert.equal(
    shouldShowDesktopConnectSso({
      isWebClient: false,
      isE2e: false,
      identityResetFailed: true,
      identityStorage: "system-keyring",
    }),
    false,
  );
  assert.equal(
    shouldShowDesktopConnectSso({
      isWebClient: false,
      isE2e: false,
      identityLocked: true,
      hasSsoSession: true,
    }),
    true,
  );
  assert.equal(
    shouldShowDesktopConnectSso({
      isWebClient: false,
      isE2e: false,
      identityLost: true,
      hasSsoSession: true,
    }),
    true,
  );
  assert.equal(
    shouldShowDesktopConnectSso({
      isWebClient: false,
      isE2e: false,
      identityResetFailed: true,
      hasSsoSession: true,
    }),
    false,
  );
});

test("only_completed_sso_skips_desktop_connect", () => {
  assert.equal(hasCompletedDesktopSsoSession({}), false);
  assert.equal(hasCompletedDesktopSsoSession({ hasSsoSession: false }), false);
  assert.equal(hasCompletedDesktopSsoSession({ hasSsoSession: true }), true);
  // Leftover display-name / unlock must not be passed as hasSsoSession.
  assert.equal(
    shouldShowDesktopConnectSso({
      isWebClient: false,
      isE2e: false,
      identityStorage: "local-file",
      hasSsoSession: false,
    }),
    true,
  );
});

test("desktop_sso_vouches_machine_onboarding_for_local_file_identity", () => {
  const pubkey =
    "4faa10d17938c90b191c6825cbfee2741f02ec966e630f4397b8b39401b1999e";
  assert.equal(
    desktopSsoVouchesMachineOnboarding({
      isWebClient: false,
      hasSsoSession: true,
      identityStorage: "local-file",
      currentPubkey: pubkey,
    }),
    true,
  );
  assert.equal(
    desktopSsoVouchesMachineOnboarding({
      isWebClient: false,
      hasSsoSession: true,
      identityStorage: "local-file",
      currentPubkey: pubkey,
      ssoLastLoginPubkey: pubkey,
    }),
    true,
  );
  assert.equal(
    desktopSsoVouchesMachineOnboarding({
      isWebClient: false,
      hasSsoSession: true,
      identityStorage: "local-file",
      currentPubkey: pubkey,
      ssoLastLoginPubkey: "bbbb".repeat(16),
    }),
    false,
  );
  assert.equal(
    desktopSsoVouchesMachineOnboarding({
      isWebClient: false,
      hasSsoSession: false,
      identityStorage: "local-file",
      currentPubkey: pubkey,
    }),
    false,
  );
  assert.equal(
    desktopSsoVouchesMachineOnboarding({
      isWebClient: true,
      hasSsoSession: true,
      identityStorage: "local-file",
      currentPubkey: pubkey,
    }),
    false,
  );
});

test("stamp_desktop_sso_machine_onboarding_writes_v2_and_legacy_keys", () => {
  const storage = createMemoryStorage({});
  const prev = globalThis.window;
  globalThis.window = {
    localStorage: storage,
    location: { href: "http://localhost/" },
  };
  try {
    const pubkey = "abcd".repeat(16);
    stampDesktopSsoMachineOnboarding(pubkey);
    assert.equal(
      storage.getItem(`buzz-machine-onboarding-complete.v2:${pubkey}`),
      "true",
    );
    assert.equal(
      storage.getItem(`buzz-onboarding-complete.v1:${pubkey}`),
      "true",
    );
  } finally {
    globalThis.window = prev;
  }
});

test("sso_display_name_wins_over_npub_truncation", () => {
  assert.equal(
    resolveSsoDisplayName("npub1mock…abcd", "npub1aaaa…zzzz", "Ada Lovelace"),
    "Ada Lovelace",
  );
  assert.equal(
    resolveSsoDisplayName("Ada Lovelace", "npub1aaaa…zzzz", "Old Name"),
    "Ada Lovelace",
  );
  assert.equal(resolveSsoDisplayName(null, "npub1aaaa…zzzz"), "npub1aaaa…zzzz");
});
