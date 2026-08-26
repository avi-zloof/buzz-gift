/**
 * Browser WebSocket factory for the relay client.
 *
 * Extracted from RelayClient so the web-path boundary is unit-testable:
 * the NIP-42 AUTH challenge can arrive before the caller has armed its
 * authRequest, so inbound frames must be delivered to the caller's buffer
 * (not handled directly). This module keeps that contract explicit and
 * covered by a regression test.
 */

export type BrowserSocketReceive = (message: unknown) => void;

export async function connectBrowserWebSocket(
  relayUrl: string,
  generation: number,
  currentGeneration: () => number,
  receive: BrowserSocketReceive,
  setSocket: (socket: WebSocket | null) => void,
): Promise<void> {
  await new Promise<void>((resolve, reject) => {
    const socket = new WebSocket(relayUrl);
    setSocket(socket);

    socket.onopen = () => {
      if (generation !== currentGeneration()) {
        socket.close();
        reject(new Error("Relay connection attempt was superseded."));
        return;
      }
      resolve();
    };

    socket.onmessage = (event) => {
      receive(event.data);
    };

    socket.onerror = () => {
      if (generation !== currentGeneration()) {
        return;
      }
      reject(new Error("Failed to connect to relay."));
    };

    socket.onclose = () => {
      if (generation !== currentGeneration()) {
        return;
      }
      receive({ type: "Close" });
    };
  });
}
