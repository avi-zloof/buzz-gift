import assert from "node:assert/strict";
import test from "node:test";

import { connectBrowserWebSocket } from "./relayBrowserSocket.ts";

test("early AUTH challenge is delivered to the receive callback, not dropped", async () => {
  const challenge = '["AUTH","challenge-before-arm"]';
  const received = [];
  let socketInstance = null;

  const OriginalWebSocket = globalThis.WebSocket;
  globalThis.WebSocket = class FakeWebSocket {
    constructor(url) {
      this.url = url;
      this.onopen = null;
      this.onmessage = null;
      this.onerror = null;
      this.onclose = null;
      socketInstance = this;
    }

    send() {}

    close() {
      this.onclose?.();
    }
  };

  try {
    const connectPromise = connectBrowserWebSocket(
      "wss://relay.example/",
      1,
      () => 1,
      (message) => received.push(message),
      () => {},
    );

    // Relay sends the NIP-42 AUTH challenge immediately on the wire, before
    // the client has armed authRequest. The web path must queue it via the
    // receive callback (the inbound buffer) instead of handling it directly.
    socketInstance.onopen();
    socketInstance.onmessage({ data: challenge });

    await connectPromise;

    assert.deepEqual(
      received,
      [challenge],
      "early AUTH challenge must reach the caller's receive buffer",
    );
  } finally {
    globalThis.WebSocket = OriginalWebSocket;
  }
});

test("superseded connection rejects and closes the socket", async () => {
  let socketInstance = null;
  let closeCalled = false;

  const OriginalWebSocket = globalThis.WebSocket;
  globalThis.WebSocket = class FakeWebSocket {
    constructor() {
      this.onopen = null;
    }

    close() {
      closeCalled = true;
    }
  };

  try {
    const connectPromise = connectBrowserWebSocket(
      "wss://relay.example/",
      1,
      () => 2, // generation has already advanced
      () => {},
      (socket) => {
        socketInstance = socket;
      },
    );

    socketInstance.onopen();

    await assert.rejects(
      connectPromise,
      /superseded/,
      "must reject when the generation changes before onopen fires",
    );
    assert.equal(closeCalled, true, "superseded socket must be closed");
  } finally {
    globalThis.WebSocket = OriginalWebSocket;
  }
});

test("close frame is delivered to the receive callback", async () => {
  let socketInstance = null;
  const received = [];

  const OriginalWebSocket = globalThis.WebSocket;
  globalThis.WebSocket = class FakeWebSocket {
    constructor() {
      this.onopen = null;
      this.onclose = null;
    }

    close() {}
  };

  try {
    const connectPromise = connectBrowserWebSocket(
      "wss://relay.example/",
      1,
      () => 1,
      (message) => received.push(message),
      (socket) => {
        socketInstance = socket;
      },
    );

    socketInstance.onopen();
    await connectPromise;

    socketInstance.onclose();

    assert.deepEqual(received, [{ type: "Close" }]);
  } finally {
    globalThis.WebSocket = OriginalWebSocket;
  }
});
