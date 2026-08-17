import assert from "node:assert/strict";
import test from "node:test";

import {
  CHECK_FOR_UPDATES_EVENT,
  subscribeCheckForUpdatesMenu,
} from "./checkForUpdatesMenu.ts";

test("subscribeCheckForUpdatesMenu is a no-op on the web client", async () => {
  let listenCalls = 0;
  const checkCalls = [];

  const unlisten = subscribeCheckForUpdatesMenu({
    isWeb: true,
    listen: async () => {
      listenCalls += 1;
      return () => {};
    },
    checkForUpdate: () => {
      checkCalls.push("check");
    },
  });

  await Promise.resolve();
  unlisten();

  assert.equal(listenCalls, 0);
  assert.deepEqual(checkCalls, []);
});

test("subscribeCheckForUpdatesMenu invokes checkForUpdate on the menu event", async () => {
  /** @type {((event: string, handler: () => void) => Promise<() => void>)} */
  let capturedHandler;
  const checkCalls = [];

  const unlisten = subscribeCheckForUpdatesMenu({
    isWeb: false,
    listen: async (event, handler) => {
      assert.equal(event, CHECK_FOR_UPDATES_EVENT);
      capturedHandler = handler;
      return () => {};
    },
    checkForUpdate: () => {
      checkCalls.push("check");
    },
  });

  await Promise.resolve();
  assert.equal(typeof capturedHandler, "function");
  capturedHandler();
  assert.deepEqual(checkCalls, ["check"]);
  unlisten();
});
