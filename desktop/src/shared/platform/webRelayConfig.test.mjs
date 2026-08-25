import assert from "node:assert/strict";
import test from "node:test";

import {
  isLoopbackHostname,
  resolveActiveWebRelayWsUrl,
  resolveDefaultWebRelayWsUrl,
  resolveWebRelayHttpFetchUrl,
} from "./webRelayConfig.ts";

const BUZZ2_WS = "wss://buzz2.aviz.co.il";
const BUZZ2_HTTP = "https://buzz2.aviz.co.il";
const PREVIEW_ORIGIN = "http://127.0.0.1:4173";
const PREVIEW_WS = "wss://buzz-int-1384.aviz.co.il";
const PREVIEW_HTTP = "https://buzz-int-1384.aviz.co.il";

test("resolveWebRelayHttpFetchUrl returns absolute relay URL cross-origin by default", () => {
  assert.equal(
    resolveWebRelayHttpFetchUrl(BUZZ2_HTTP, PREVIEW_ORIGIN),
    BUZZ2_HTTP,
  );
});

test("resolveWebRelayHttpFetchUrl keeps relay URL when page matches relay origin", () => {
  assert.equal(
    resolveWebRelayHttpFetchUrl(BUZZ2_HTTP, "https://buzz2.aviz.co.il"),
    BUZZ2_HTTP,
  );
});

test("resolveWebRelayHttpFetchUrl can opt into the Vite proxy bridge", () => {
  assert.equal(
    resolveWebRelayHttpFetchUrl(BUZZ2_HTTP, PREVIEW_ORIGIN, true),
    "",
  );
});

test("resolveWebRelayHttpFetchUrl maps buzz2 wss default to absolute https fetch base", () => {
  assert.equal(BUZZ2_WS.replace(/^ws/i, "http"), BUZZ2_HTTP);
  assert.equal(
    resolveWebRelayHttpFetchUrl(BUZZ2_HTTP, PREVIEW_ORIGIN),
    BUZZ2_HTTP,
  );
});

test("isLoopbackHostname covers local Vite hosts", () => {
  assert.equal(isLoopbackHostname("localhost"), true);
  assert.equal(isLoopbackHostname("127.0.0.1"), true);
  assert.equal(isLoopbackHostname("[::1]"), true);
  assert.equal(isLoopbackHostname("buzz-int-1384.aviz.co.il"), false);
});

test("resolveDefaultWebRelayWsUrl uses page origin on a public host", () => {
  assert.equal(resolveDefaultWebRelayWsUrl(BUZZ2_WS, PREVIEW_WS), PREVIEW_WS);
});

test("resolveDefaultWebRelayWsUrl keeps baked default on localhost Vite", () => {
  assert.equal(
    resolveDefaultWebRelayWsUrl(BUZZ2_WS, "ws://127.0.0.1:4173"),
    BUZZ2_WS,
  );
});

test("resolveActiveWebRelayWsUrl remaps baked-default leftover on preview host", () => {
  assert.equal(
    resolveActiveWebRelayWsUrl({
      configuredDefault: BUZZ2_WS,
      pageWsUrl: PREVIEW_WS,
      storedOverride: BUZZ2_WS,
    }),
    PREVIEW_WS,
  );
});

test("resolveActiveWebRelayWsUrl keeps an explicit other community", () => {
  assert.equal(
    resolveActiveWebRelayWsUrl({
      configuredDefault: BUZZ2_WS,
      pageWsUrl: PREVIEW_WS,
      storedOverride: "wss://other.example.com",
    }),
    "wss://other.example.com",
  );
});

test("resolveWebRelayHttpFetchUrl does not use Vite proxy on a public host", () => {
  assert.equal(
    resolveWebRelayHttpFetchUrl(BUZZ2_HTTP, PREVIEW_HTTP, true),
    BUZZ2_HTTP,
  );
});
