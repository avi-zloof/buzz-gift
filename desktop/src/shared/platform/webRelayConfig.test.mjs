import assert from "node:assert/strict";
import test from "node:test";

import {
  resolveWebRelayHttpFetchUrl,
} from "./webRelayConfig.ts";

const BUZZ2_WS = "wss://buzz2.aviz.co.il";
const BUZZ2_HTTP = "https://buzz2.aviz.co.il";
const PREVIEW_ORIGIN = "http://127.0.0.1:4173";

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
