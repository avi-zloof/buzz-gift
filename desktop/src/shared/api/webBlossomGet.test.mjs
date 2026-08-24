import assert from "node:assert/strict";
import test from "node:test";

import {
  encodeBlossomAuthHeader,
  extractServerAuthority,
  isWebRelayMediaUrl,
  MEDIA_GET_AUTH_EXPIRY_SECS,
  resetWebBlossomGetAuth,
  signBlossomGetAuthHeader,
  webFetchRelayMediaResponse,
  webRelayCanonicalOrigin,
  webRelayMediaFetchUrl,
} from "./webBlossomGet.ts";

const HASH = "e81d0ef273daef7a70f0c2a1ffc91d030eedd9ec023cc52df75e6d6132ea0051";
const RELAY_WS = "wss://buzz2.example.com";
const RELAY_HTTP = "https://buzz2.example.com";
const MEDIA_URL = `${RELAY_HTTP}/media/${HASH}.png`;

function relayDeps(overrides = {}) {
  return {
    getRelayHttpUrl: () => RELAY_HTTP,
    getRelayWsUrl: () => RELAY_WS,
    nowSecs: 1_700_000_000,
    signEvent: async (input) => ({
      kind: input.kind,
      content: input.content,
      tags: input.tags,
      created_at: 1_700_000_000,
    }),
    ...overrides,
  };
}

function decodeAuthHeader(header) {
  assert.equal(header.startsWith("Nostr "), true);
  const b64 = header
    .slice("Nostr ".length)
    .replaceAll("-", "+")
    .replaceAll("_", "/");
  const pad = b64.length % 4 === 0 ? "" : "=".repeat(4 - (b64.length % 4));
  return JSON.parse(Buffer.from(b64 + pad, "base64").toString("utf8"));
}

test("extractServerAuthority uses host[:port] like the desktop signer", () => {
  assert.equal(
    extractServerAuthority("https://buzz2.example.com"),
    "buzz2.example.com",
  );
  assert.equal(
    extractServerAuthority("http://localhost:3000"),
    "localhost:3000",
  );
  assert.equal(extractServerAuthority("not-a-url"), null);
});

test("encodeBlossomAuthHeader is URL-safe and unpadded", () => {
  const encoded = encodeBlossomAuthHeader({ hello: "world+" });
  assert.equal(encoded.includes("+"), false);
  assert.equal(encoded.includes("/"), false);
  assert.equal(encoded.endsWith("="), false);
});

test("webRelayCanonicalOrigin comes from the WS URL, not the Vite proxy base", () => {
  assert.equal(
    webRelayCanonicalOrigin({
      getRelayHttpUrl: () => "",
      getRelayWsUrl: () => RELAY_WS,
    }),
    RELAY_HTTP,
  );
});

test("isWebRelayMediaUrl accepts same-relay /media/ and rejects third parties", () => {
  const deps = relayDeps();
  assert.equal(isWebRelayMediaUrl(MEDIA_URL, deps), true);
  assert.equal(
    isWebRelayMediaUrl(`${RELAY_HTTP}/media/${HASH}.thumb.jpg`, deps),
    true,
  );
  assert.equal(
    isWebRelayMediaUrl(`https://evil.example/media/${HASH}.png`, deps),
    false,
  );
  assert.equal(isWebRelayMediaUrl(`${RELAY_HTTP}/upload`, deps), false);
});

test("webRelayMediaFetchUrl uses a same-origin path when the HTTP base is empty", () => {
  assert.equal(
    webRelayMediaFetchUrl(MEDIA_URL, { getRelayHttpUrl: () => "" }),
    `/media/${HASH}.png`,
  );
  assert.equal(
    webRelayMediaFetchUrl(MEDIA_URL, { getRelayHttpUrl: () => RELAY_HTTP }),
    MEDIA_URL,
  );
});

test("signBlossomGetAuthHeader is server-scoped t=get with no x tag", async () => {
  const header = await signBlossomGetAuthHeader(
    MEDIA_GET_AUTH_EXPIRY_SECS,
    relayDeps(),
  );
  const event = decodeAuthHeader(header);
  assert.equal(event.kind, 24242);
  assert.equal(event.content, "Get buzz-media");
  const tags = Object.fromEntries(event.tags);
  assert.equal(tags.t, "get");
  assert.equal(tags.server, "buzz2.example.com");
  assert.equal(tags.expiration, String(1_700_000_000 + 600));
  assert.equal(tags.x, undefined);
});

test("webFetchRelayMediaResponse sends Authorization and never fetches off-relay URLs", async () => {
  resetWebBlossomGetAuth();
  const fetched = [];
  const deps = relayDeps({
    fetch: async (input, init) => {
      fetched.push({ url: String(input), init });
      return new Response(new Uint8Array([1, 2, 3]), { status: 200 });
    },
  });

  await assert.rejects(
    () =>
      webFetchRelayMediaResponse(
        `https://evil.example/media/${HASH}.png`,
        deps,
      ),
    /relay-hosted/,
  );
  assert.equal(fetched.length, 0);

  const response = await webFetchRelayMediaResponse(MEDIA_URL, deps);
  assert.equal(response.ok, true);
  assert.equal(fetched.length, 1);
  assert.equal(fetched[0].url, MEDIA_URL);
  assert.equal(fetched[0].init.credentials, "omit");
  const event = decodeAuthHeader(fetched[0].init.headers.Authorization);
  assert.equal(event.tags.find((tag) => tag[0] === "t")[1], "get");
  assert.equal(
    event.tags.find((tag) => tag[0] === "server")[1],
    "buzz2.example.com",
  );
});

test("webFetchRelayMediaResponse reuses a cached t=get token", async () => {
  resetWebBlossomGetAuth();
  let signCount = 0;
  const deps = relayDeps({
    signEvent: async (input) => {
      signCount += 1;
      return { kind: input.kind, content: input.content, tags: input.tags };
    },
    fetch: async () => new Response(new Uint8Array([9]), { status: 200 }),
  });

  await webFetchRelayMediaResponse(MEDIA_URL, deps);
  await webFetchRelayMediaResponse(
    `${RELAY_HTTP}/media/${HASH}.thumb.jpg`,
    deps,
  );
  assert.equal(signCount, 1);
});
