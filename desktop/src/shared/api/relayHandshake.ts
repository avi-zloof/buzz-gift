/**
 * NIP-42 handshake completion for `RelayClient.connect()`.
 *
 * Frames that arrive during the TCP/TLS upgrade are queued on the inbound
 * buffer and drained here. AUTH success must unblock the session even if that
 * drain is still processing leftover frames — awaiting drain after AUTH is
 * what left `sendMessage` stuck on `ensureConnected()` with no WS EVENT
 * (INT-1428).
 */

export async function completeRelayHandshake({
  drain,
  authentication,
  overflow,
}: {
  drain: Promise<void>;
  authentication: Promise<void>;
  overflow: Promise<never>;
}): Promise<void> {
  // Drain runs so a buffered AUTH challenge can be handled; overflow aborts
  // a handshake that queued too many frames. Whichever settles first, AUTH
  // is the gate that means the socket is usable.
  await Promise.race([drain, authentication, overflow]);
  await authentication;
}
