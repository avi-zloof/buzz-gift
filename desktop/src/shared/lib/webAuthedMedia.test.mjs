import assert from "node:assert/strict";
import test from "node:test";

import { resetWebBlossomGetAuth } from "../api/webBlossomGet.ts";
import {
  peekWebMediaBlobUrl,
  resetWebMediaBlobCache,
  resolveWebAuthedMediaSrc,
} from "./webAuthedMedia.ts";

const HASH = "e81d0ef273daef7a70f0c2a1ffc91d030eedd9ec023cc52df75e6d6132ea0051";
const RELAY_HTTP = "https://buzz2.example.com";
const MEDIA_URL = `${RELAY_HTTP}/media/${HASH}.png`;

function relayDeps(overrides = {}) {
  return {
    getRelayHttpUrl: () => RELAY_HTTP,
    getRelayWsUrl: () => "wss://buzz2.example.com",
    nowSecs: 1_700_000_000,
    signEvent: async (input) => ({
      kind: input.kind,
      content: input.content,
      tags: input.tags,
    }),
    ...overrides,
  };
}

test("resolveWebAuthedMediaSrc passes off-relay URLs through without fetch", async () => {
  resetWebMediaBlobCache();
  let fetches = 0;
  const src = await resolveWebAuthedMediaSrc(
    `https://cdn.example/pic.png`,
    relayDeps({
      fetch: async () => {
        fetches += 1;
        return new Response("nope");
      },
    }),
  );
  assert.equal(src, "https://cdn.example/pic.png");
  assert.equal(fetches, 0);
});

test("resolveWebAuthedMediaSrc caches a blob URL and coalesces in-flight fetches", async () => {
  resetWebMediaBlobCache();
  const created = [];
  const originalCreate = URL.createObjectURL;
  const originalRevoke = URL.revokeObjectURL;
  URL.createObjectURL = (blob) => {
    const objectUrl = `blob:test-${created.length}-${blob.size}`;
    created.push(objectUrl);
    return objectUrl;
  };
  URL.revokeObjectURL = () => {};

  let fetches = 0;
  let release;
  const gate = new Promise((resolve) => {
    release = resolve;
  });
  const deps = relayDeps({
    fetch: async () => {
      fetches += 1;
      await gate;
      return new Response(new Uint8Array([1, 2, 3, 4]), {
        status: 200,
        headers: { "content-type": "image/png" },
      });
    },
  });

  try {
    const first = resolveWebAuthedMediaSrc(MEDIA_URL, deps);
    const second = resolveWebAuthedMediaSrc(MEDIA_URL, deps);
    release();
    const [a, b] = await Promise.all([first, second]);
    assert.equal(fetches, 1);
    assert.equal(a, b);
    assert.equal(a.startsWith("blob:"), true);
    assert.equal(peekWebMediaBlobUrl(MEDIA_URL), a);

    const cached = await resolveWebAuthedMediaSrc(MEDIA_URL, deps);
    assert.equal(cached, a);
    assert.equal(fetches, 1);

    resetWebMediaBlobCache();
    assert.equal(peekWebMediaBlobUrl(MEDIA_URL), undefined);
  } finally {
    URL.createObjectURL = originalCreate;
    URL.revokeObjectURL = originalRevoke;
    resetWebBlossomGetAuth();
  }
});
