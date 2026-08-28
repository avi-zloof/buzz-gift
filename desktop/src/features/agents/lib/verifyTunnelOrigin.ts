/** Poll until the public tunnel URL serves the same bytes as the local loopback origin. */

export type TunnelOriginVerifyResult =
  | { status: "verified" }
  | { status: "failed"; reason: string };

const DEFAULT_TIMEOUT_MS = 90_000;
const DEFAULT_POLL_MS = 3_000;

async function sha256Hex(body: string): Promise<string> {
  const data = new TextEncoder().encode(body);
  const hash = await crypto.subtle.digest("SHA-256", data);
  return [...new Uint8Array(hash)]
    .map((byte) => byte.toString(16).padStart(2, "hex"))
    .join("");
}

async function fetchBody(
  url: string,
): Promise<
  | { ok: true; body: string; status: number }
  | { ok: false; status: number; reason: string }
> {
  try {
    const response = await fetch(url, { cache: "no-store" });
    const body = await response.text();
    if (!response.ok) {
      return {
        ok: false,
        status: response.status,
        reason: `HTTP ${response.status}`,
      };
    }
    return { ok: true, body, status: response.status };
  } catch (cause) {
    return {
      ok: false,
      status: 0,
      reason: cause instanceof Error ? cause.message : "fetch failed",
    };
  }
}

/**
 * Registrar success is not enough — the tunnel must actually serve the local origin.
 * Compares SHA-256 of response bodies (same discipline as INT-1370 loopback proof).
 */
export async function verifyTunnelServesLocalOrigin(input: {
  localUrl: string;
  tunnelUrl: string;
  timeoutMs?: number;
  pollIntervalMs?: number;
}): Promise<TunnelOriginVerifyResult> {
  const timeoutMs = input.timeoutMs ?? DEFAULT_TIMEOUT_MS;
  const pollIntervalMs = input.pollIntervalMs ?? DEFAULT_POLL_MS;
  const deadline = Date.now() + timeoutMs;
  let lastTunnelError = "tunnel not reachable";

  while (Date.now() < deadline) {
    const local = await fetchBody(input.localUrl);
    if (!local.ok) {
      return {
        status: "failed",
        reason: `Local loopback origin is not reachable at ${input.localUrl} (${local.reason})`,
      };
    }
    const tunnel = await fetchBody(input.tunnelUrl);
    if (!tunnel.ok) {
      lastTunnelError = `tunnel ${input.tunnelUrl} returned ${tunnel.reason}`;
      await sleep(pollIntervalMs);
      continue;
    }
    const localHash = await sha256Hex(local.body);
    const tunnelHash = await sha256Hex(tunnel.body);
    if (localHash === tunnelHash) {
      return { status: "verified" };
    }
    lastTunnelError = `tunnel body SHA-256 (${tunnelHash.slice(0, 8)}…) does not match local loopback (${localHash.slice(0, 8)}…) — wrong connector or ingress not pointing at this machine`;
    await sleep(pollIntervalMs);
  }

  return {
    status: "failed",
    reason: `Tunnel did not serve the local origin within ${timeoutMs / 1000}s. Last check: ${lastTunnelError}. Atlas may have returned success without creating Cloudflare ingress.`,
  };
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}
