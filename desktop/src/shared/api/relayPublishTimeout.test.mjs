import assert from "node:assert/strict";
import test from "node:test";

import { raceTimeout } from "./relayPublishTimeout.ts";

test("raceTimeout resolves when the work finishes inside the budget", async () => {
  const value = await raceTimeout(Promise.resolve("ok"), 25_000, "timed out");
  assert.equal(value, "ok");
});

test("raceTimeout rejects when the work never settles", async () => {
  const timers = [];
  const pending = raceTimeout(
    new Promise(() => {}),
    5,
    "Timed out while sending the message.",
    (fn) => {
      const id = timers.length + 1;
      timers.push({ id, fn });
      return id;
    },
    (id) => {
      const index = timers.findIndex((timer) => timer.id === id);
      if (index >= 0) timers.splice(index, 1);
    },
  );
  assert.equal(timers.length, 1);
  timers[0].fn();
  await assert.rejects(pending, /Timed out while sending the message/);
});

test("raceTimeout rejects immediately for a non-positive budget", async () => {
  await assert.rejects(
    raceTimeout(
      Promise.resolve("ok"),
      0,
      "Timed out while sending the message.",
    ),
    /Timed out while sending the message/,
  );
});
