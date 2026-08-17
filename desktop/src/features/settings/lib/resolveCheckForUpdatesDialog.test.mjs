import assert from "node:assert/strict";
import test from "node:test";

import { resolveCheckForUpdatesDialog } from "./resolveCheckForUpdatesDialog.ts";

test("manual check when versions are equal shows the up-to-date dialog", () => {
  assert.deepEqual(
    resolveCheckForUpdatesDialog({
      currentVersion: "0.7.1",
      detectedVersion: null,
      isWeb: false,
      manualCheckOpen: true,
      status: { state: "up-to-date" },
    }),
    { kind: "up-to-date", currentVersion: "0.7.1" },
  );
});

test("manual check when published is newer shows the update-available dialog", () => {
  assert.deepEqual(
    resolveCheckForUpdatesDialog({
      currentVersion: "0.7.1",
      detectedVersion: "0.7.2",
      isWeb: false,
      manualCheckOpen: true,
      status: { state: "available", version: "0.7.2" },
    }),
    {
      kind: "available",
      canInstall: false,
      currentVersion: "0.7.1",
      isPreparing: true,
      version: "0.7.2",
    },
  );
});

test("manual check when the download is ready offers Update Now", () => {
  assert.deepEqual(
    resolveCheckForUpdatesDialog({
      currentVersion: "0.7.1",
      detectedVersion: "0.7.2",
      isWeb: false,
      manualCheckOpen: true,
      status: { state: "ready" },
    }),
    {
      kind: "available",
      canInstall: true,
      currentVersion: "0.7.1",
      isPreparing: false,
      version: "0.7.2",
    },
  );
});

test("background up-to-date status does not open a dialog", () => {
  assert.deepEqual(
    resolveCheckForUpdatesDialog({
      currentVersion: "0.7.1",
      detectedVersion: null,
      isWeb: false,
      manualCheckOpen: false,
      status: { state: "up-to-date" },
    }),
    { kind: "hidden" },
  );
});

test("web client never shows the check-for-updates dialog", () => {
  assert.deepEqual(
    resolveCheckForUpdatesDialog({
      currentVersion: "0.7.1",
      detectedVersion: "0.7.2",
      isWeb: true,
      manualCheckOpen: true,
      status: { state: "up-to-date" },
    }),
    { kind: "hidden" },
  );
});

test("manual check surfaces error and unavailable results", () => {
  assert.deepEqual(
    resolveCheckForUpdatesDialog({
      currentVersion: "0.7.1",
      detectedVersion: null,
      isWeb: false,
      manualCheckOpen: true,
      status: { state: "error", message: "network down" },
    }),
    { kind: "error", message: "network down" },
  );
  assert.deepEqual(
    resolveCheckForUpdatesDialog({
      currentVersion: "0.7.1",
      detectedVersion: null,
      isWeb: false,
      manualCheckOpen: true,
      status: { state: "unavailable" },
    }),
    { kind: "unavailable" },
  );
});
