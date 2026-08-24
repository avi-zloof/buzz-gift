import assert from "node:assert/strict";
import test from "node:test";

import { verifyTunnelServesLocalOrigin } from "./verifyTunnelOrigin.ts";

const originalFetch = globalThis.fetch;

test("verifyTunnelServesLocalOrigin passes when tunnel matches local", async () => {
  const body = "<html>demo</html>";
  globalThis.fetch = async (url) => {
    const href = String(url);
    if (href.includes("127.0.0.1") || href.includes("buzz-app")) {
      return new Response(body, { status: 200 });
    }
    return new Response("missing", { status: 404 });
  };
  try {
    const result = await verifyTunnelServesLocalOrigin({
      localUrl: "http://127.0.0.1:18780/",
      tunnelUrl: "https://buzz-app-demo.aviz.co.il/",
      timeoutMs: 500,
      pollIntervalMs: 50,
    });
    assert.equal(result.status, "verified");
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("verifyTunnelServesLocalOrigin fails when tunnel stays 502", async () => {
  globalThis.fetch = async (url) => {
    const href = String(url);
    if (href.includes("127.0.0.1")) {
      return new Response("ok", { status: 200 });
    }
    return new Response("error code: 502", { status: 502 });
  };
  try {
    const result = await verifyTunnelServesLocalOrigin({
      localUrl: "http://127.0.0.1:18780/",
      tunnelUrl: "https://buzz-app-demo.aviz.co.il/",
      timeoutMs: 200,
      pollIntervalMs: 50,
    });
    assert.equal(result.status, "failed");
    assert.match(result.reason, /502|did not serve/i);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("verifyTunnelServesLocalOrigin fails when hashes differ", async () => {
  globalThis.fetch = async (url) => {
    const href = String(url);
    if (href.includes("127.0.0.1")) {
      return new Response("local-page", { status: 200 });
    }
    return new Response("foreign-page", { status: 200 });
  };
  try {
    const result = await verifyTunnelServesLocalOrigin({
      localUrl: "http://127.0.0.1:18780/",
      tunnelUrl: "https://buzz-app-demo.aviz.co.il/",
      timeoutMs: 200,
      pollIntervalMs: 50,
    });
    assert.equal(result.status, "failed");
    assert.match(result.reason, /does not match local loopback/i);
  } finally {
    globalThis.fetch = originalFetch;
  }
});
