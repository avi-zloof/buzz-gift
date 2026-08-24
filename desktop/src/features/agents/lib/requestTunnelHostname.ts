import { intendedAgentAppHostname } from "./provisionAgentApp";
import { verifyTunnelServesLocalOrigin } from "./verifyTunnelOrigin";

export type TunnelRegisterResult =
  | { status: "registered"; tunnelUrl: string }
  | { status: "skipped"; reason: string }
  | { status: "failed"; reason: string };

/**
 * Ask Atlas (or another registrar) to map an intranet hostname to a Luf origin.
 * `BUZZ_AGENT_APP_TUNNEL_REGISTER_URL` must accept POST JSON
 * `{ hostname, localUrl, agentName }` and return `{ tunnelUrl }` on success.
 *
 * Atlas must create Cloudflare ingress + DNS; we verify the tunnel actually
 * serves the local loopback before reporting success (registrar can lie).
 */
export async function requestTunnelHostnameRegistration(input: {
  agentName: string;
  localUrl: string;
}): Promise<TunnelRegisterResult> {
  const registerUrl = import.meta.env.VITE_AGENT_APP_TUNNEL_REGISTER_URL?.trim();
  if (!registerUrl) {
    return {
      status: "skipped",
      reason:
        "Tunnel registrar URL is not configured on this Desktop (Atlas hosts Cloudflare credentials).",
    };
  }
  const hostname = intendedAgentAppHostname(input.agentName);
  try {
    const response = await fetch(registerUrl, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        hostname,
        localUrl: input.localUrl,
        agentName: input.agentName,
      }),
    });
    const body = (await response.json().catch(() => ({}))) as {
      tunnelUrl?: string;
      error?: string;
    };
    if (!response.ok) {
      return {
        status: "failed",
        reason: body.error ?? `registrar returned ${response.status}`,
      };
    }
    const tunnelUrl = body.tunnelUrl?.trim();
    if (!tunnelUrl) {
      return { status: "failed", reason: "registrar response missing tunnelUrl" };
    }
    const verified = await verifyTunnelServesLocalOrigin({
      localUrl: input.localUrl,
      tunnelUrl,
    });
    if (verified.status === "failed") {
      return {
        status: "failed",
        reason: `Registrar reported success but tunnel verification failed: ${verified.reason}`,
      };
    }
    return { status: "registered", tunnelUrl };
  } catch (cause) {
    return {
      status: "failed",
      reason: cause instanceof Error ? cause.message : "tunnel registration failed",
    };
  }
}
