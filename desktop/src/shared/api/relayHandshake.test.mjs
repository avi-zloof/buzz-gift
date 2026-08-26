import assert from "node:assert/strict";
import test from "node:test";

import { completeRelayHandshake } from "./relayHandshake.ts";

test("AUTH success unblocks handshake while drain is still pending", async () => {
  let drainReleased = false;
  let resolveDrain = () => {};
  const drain = new Promise((resolve) => {
    resolveDrain = () => {
      drainReleased = true;
      resolve();
    };
  });
  let resolveAuth = () => {};
  const authentication = new Promise((resolve) => {
    resolveAuth = resolve;
  });
  const overflow = new Promise(() => {});

  const handshake = completeRelayHandshake({
    drain,
    authentication,
    overflow,
  });

  resolveAuth();
  await handshake;
  assert.equal(
    drainReleased,
    false,
    "connect must not await drain after AUTH (INT-1428)",
  );
  resolveDrain();
});

test("handshake waits for AUTH when drain completes first", async () => {
  let authenticated = false;
  let resolveAuth = () => {};
  const authentication = new Promise((resolve) => {
    resolveAuth = () => {
      authenticated = true;
      resolve();
    };
  });

  const handshake = completeRelayHandshake({
    drain: Promise.resolve(),
    authentication,
    overflow: new Promise(() => {}),
  });

  await Promise.resolve();
  assert.equal(authenticated, false);
  resolveAuth();
  await handshake;
  assert.equal(authenticated, true);
});

test("handshake rejects when AUTH rejects even if drain never settles", async () => {
  await assert.rejects(
    completeRelayHandshake({
      drain: new Promise(() => {}),
      authentication: Promise.reject(
        new Error("Relay authentication timed out."),
      ),
      overflow: new Promise(() => {}),
    }),
    /authentication timed out/,
  );
});
