import assert from "node:assert/strict";
import test from "node:test";

import { buildPersistedAgentAppConfig } from "./agentAppConfig.ts";

test("buildPersistedAgentAppConfig stores path, port, and tunnel for path 2", () => {
  const cfg = buildPersistedAgentAppConfig({
    displayName: "Luf App 1542",
    localAppPath: "/tmp/demo",
    publishedAppUrl: "https://buzz-app-luf-app-1542.aviz.co.il",
    resolvedLocalUrl: "http://127.0.0.1:49152/",
  });
  assert.equal(cfg?.mode, "local_path");
  assert.equal(cfg?.localPath, "/tmp/demo");
  assert.equal(cfg?.localPort, 49152);
  assert.equal(cfg?.tunnelUrl, "https://buzz-app-luf-app-1542.aviz.co.il");
});

test("buildPersistedAgentAppConfig stores localhost and tunnel for path 1", () => {
  const cfg = buildPersistedAgentAppConfig({
    displayName: "Probe",
    localAppUrl: "http://127.0.0.1:18780/",
    publishedAppUrl: "https://buzz-app-probe.aviz.co.il",
    resolvedLocalUrl: "http://127.0.0.1:18780/",
  });
  assert.equal(cfg?.mode, "localhost");
  assert.equal(cfg?.localUrl, "http://127.0.0.1:18780/");
});
