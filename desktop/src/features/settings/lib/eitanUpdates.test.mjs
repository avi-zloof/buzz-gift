import assert from "node:assert/strict";
import test from "node:test";

import {
  EITAN_INSTALL_COMMAND,
  EITAN_LATEST_JSON_URL,
  isNewerVersion,
  parseLatestJsonVersion,
  shouldShowLaunchUpdatePrompt,
} from "./eitanUpdates.ts";

test("points at the Eitan updater host, not GitHub releases", () => {
  assert.equal(
    EITAN_LATEST_JSON_URL,
    "https://updates.aviz.co.il/assets/desktop-updates/latest.json",
  );
  assert.match(EITAN_INSTALL_COMMAND, /updates\.aviz\.co\.il/);
  assert.match(EITAN_INSTALL_COMMAND, /install-eitan-buzz\.sh/);
  assert.equal(EITAN_INSTALL_COMMAND.includes("github.com"), false);
});

test("isNewerVersion compares dotted triples and ignores prerelease suffixes", () => {
  assert.equal(isNewerVersion("0.6.9", "0.6.6"), true);
  assert.equal(isNewerVersion("0.6.6", "0.6.6"), false);
  assert.equal(isNewerVersion("0.6.6", "0.6.9"), false);
  assert.equal(isNewerVersion("0.7.0", "0.6.9"), true);
  assert.equal(isNewerVersion("0.6.9", "0.0.0-e2e"), true);
  assert.equal(isNewerVersion("not-a-version", "0.6.6"), false);
});

test("parseLatestJsonVersion reads Tauri latest.json", () => {
  assert.equal(parseLatestJsonVersion({ version: "0.6.9" }), "0.6.9");
  assert.equal(parseLatestJsonVersion({ version: " 0.6.9 " }), "0.6.9");
  assert.equal(parseLatestJsonVersion({ notes: "no version" }), null);
  assert.equal(parseLatestJsonVersion(null), null);
  assert.equal(parseLatestJsonVersion({ version: "" }), null);
});

test("launch prompt is desktop-only and only when latest.json is ahead", () => {
  assert.equal(
    shouldShowLaunchUpdatePrompt({
      currentVersion: "0.6.6",
      dismissed: false,
      isWeb: false,
      publishedVersion: "0.6.9",
    }),
    true,
  );
  assert.equal(
    shouldShowLaunchUpdatePrompt({
      currentVersion: "0.6.9",
      dismissed: false,
      isWeb: false,
      publishedVersion: "0.6.9",
    }),
    false,
  );
  assert.equal(
    shouldShowLaunchUpdatePrompt({
      currentVersion: "0.6.6",
      dismissed: false,
      isWeb: true,
      publishedVersion: "0.6.9",
    }),
    false,
  );
  assert.equal(
    shouldShowLaunchUpdatePrompt({
      currentVersion: "0.6.6",
      dismissed: true,
      isWeb: false,
      publishedVersion: "0.6.9",
    }),
    false,
  );
});
