import assert from "node:assert/strict";
import test from "node:test";

import {
  intendedAgentAppHostname,
  provisionAgentApp,
} from "./provisionAgentApp.ts";

test("refuses trycloudflare as a provisioned tunnel", () => {
  const result = provisionAgentApp({
    agentName: "Luf-Probe-828",
    tunnelUrl: "https://example.trycloudflare.com",
  });
  assert.equal(result.status, "needs_register");
  assert.equal(result.tunnelUrl, null);
  assert.match(result.reason, /trycloudflare/i);
});

test("accepts an intranet-gated hostname as provisioned", () => {
  const result = provisionAgentApp({
    agentName: "Luf-Probe-828",
    tunnelUrl: "https://buzz-app-luf-probe-828.aviz.co.il",
  });
  assert.equal(result.status, "provisioned");
  assert.equal(result.tunnelUrl, "https://buzz-app-luf-probe-828.aviz.co.il");
});

test("accepts a public https URL as provisioned", () => {
  const result = provisionAgentApp({
    agentName: "google-agent",
    tunnelUrl: "https://google.com",
  });
  assert.equal(result.status, "provisioned");
  assert.equal(result.tunnelUrl, "https://google.com");
});

test("accepts a public https URL as provisioned", () => {
  const result = provisionAgentApp({
    agentName: "google-agent",
    tunnelUrl: "https://google.com",
  });
  assert.equal(result.status, "provisioned");
  assert.equal(result.tunnelUrl, "https://google.com");
});

test("without a registered hostname, returns needs_register", () => {
  const result = provisionAgentApp({
    agentName: "Luf-Probe-828",
    localUrl: "http://127.0.0.1:8088",
  });
  assert.equal(result.status, "needs_register");
  assert.equal(result.hostname, intendedAgentAppHostname("Luf-Probe-828"));
  assert.match(result.hostname, /\.aviz\.co\.il$/);
});
