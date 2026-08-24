import assert from "node:assert/strict";
import test from "node:test";

import { resolveProvisionerAppConfig } from "./provisionerAutoCreate.ts";

test("resolveProvisionerAppConfig rejects both local url and path", async () => {
  await assert.rejects(
    () =>
      resolveProvisionerAppConfig({
        displayName: "Demo",
        localAppUrl: "http://127.0.0.1:9/",
        localAppPath: "/tmp/demo",
      }),
    /only one of local-app-url or local-app-path/i,
  );
});

test("resolveProvisionerAppConfig returns empty config without app inputs", async () => {
  const result = await resolveProvisionerAppConfig({ displayName: "Demo" });
  assert.deepEqual(result, {
    envVars: {},
    publishedAppUrl: null,
    agentApp: null,
  });
});
