import { isTauri } from "@tauri-apps/api/core";

import { invokeTauri, signRelayEvent } from "@/shared/api/tauri";
import { intendedAgentAppHostname } from "./agentAppHostname";
import { verifyTunnelServesLocalOrigin } from "./verifyTunnelOrigin";

const NIP98_KIND = 27235;
const ATLAS_REQUEST_TIMEOUT_MS = 30_000;

export type TunnelProvisionResult =
  | { status: "provisioned" }
  | { status: "skipped"; reason: string }
  | { status: "failed"; reason: string };

export type TunnelRegisterResult =
  | { status: "registered"; tunnelUrl: string }
  | { status: "skipped"; reason: string }
  | { status: "failed"; reason: string };

function tunnelProvisionUrl(): string | null {
  const configured = import.meta.env.VITE_AGENT_APP_TUNNEL_PROVISION_URL?.trim();
  if (configured) return configured;
  return "https://atlas.aviz.co.il/api/tunnel/provision";
}

function tunnelRegisterUrl(): string | null {
  const configured = import.meta.env.VITE_AGENT_APP_TUNNEL_REGISTER_URL?.trim();
  if (configured) return configured;
  return "https://atlas.aviz.co.il/api/tunnel/register";
}

async function sha256Hex(text: string): Promise<string> {
  const digest = await crypto.subtle.digest(
    "SHA-256",
    new TextEncoder().encode(text),
  );
  return Array.from(new Uint8Array(digest))
    .map((byte) => byte.toString(16).padStart(2, "0"))
    .join("");
}

async function nip98PostHeader(url: string, body: string): Promise<string> {
  const authEvent = await signRelayEvent({
    kind: NIP98_KIND,
    content: "",
    tags: [
      ["u", url],
      ["method", "POST"],
      ["payload", await sha256Hex(body)],
      ["nonce", crypto.randomUUID()],
    ],
  });
  return `Nostr ${btoa(JSON.stringify(authEvent))}`;
}

async function atlasPost<T>(
  url: string,
  payload: Record<string, unknown>,
): Promise<
  | { ok: true; body: T }
  | { ok: false; status: number; error: string }
> {
  const body = JSON.stringify(payload);
  const authorization = await nip98PostHeader(url, body);
  const response = await fetch(url, {
    method: "POST",
    headers: {
      Authorization: authorization,
      "Content-Type": "application/json",
    },
    body,
    signal: AbortSignal.timeout(ATLAS_REQUEST_TIMEOUT_MS),
  });
  const json = (await response.json().catch(() => ({}))) as Record<
    string,
    unknown
  >;
  if (!response.ok) {
    const message =
      typeof json.error === "string" ? json.error : `HTTP ${response.status}`;
    return { ok: false, status: response.status, error: message };
  }
  return { ok: true, body: json as T };
}

/**
 * Ensure the Desktop owner has a per-owner Cloudflare tunnel connector token.
 * Atlas binds `ownerPubkey` to the NIP-98 caller — arbitrary pubkeys are rejected.
 */
export async function ensureOwnerTunnelProvisioned(
  ownerPubkey: string,
): Promise<TunnelProvisionResult> {
  const provisionUrl = tunnelProvisionUrl();
  if (!provisionUrl) {
    return {
      status: "skipped",
      reason:
        "Tunnel provision URL is not configured on this Desktop (Atlas hosts Cloudflare credentials).",
    };
  }
  if (!isTauri()) {
    return {
      status: "skipped",
      reason:
        "Agent App tunnel provisioning requires the Desktop app to store the connector token.",
    };
  }

  const result = await atlasPost<{
    connectorToken?: string;
    tunnelId?: string;
    tunnelName?: string;
  }>(provisionUrl, { ownerPubkey });

  if (!result.ok) {
    return { status: "failed", reason: result.error };
  }

  const connectorToken = result.body.connectorToken?.trim();
  if (!connectorToken) {
    return {
      status: "failed",
      reason: "Atlas provision response missing connectorToken",
    };
  }

  try {
    await invokeTauri<string>("write_agent_app_tunnel_token", {
      token: connectorToken,
    });
  } catch (cause) {
    return {
      status: "failed",
      reason:
        cause instanceof Error
          ? cause.message
          : "could not persist connector token",
    };
  }

  return { status: "provisioned" };
}

/**
 * Register an agent App hostname on the owner's tunnel and verify origin.
 */
export async function registerAgentAppTunnel(input: {
  ownerPubkey: string;
  agentName: string;
  localUrl: string;
}): Promise<TunnelRegisterResult> {
  const registerUrl = tunnelRegisterUrl();
  if (!registerUrl) {
    return {
      status: "skipped",
      reason:
        "Tunnel registrar URL is not configured on this Desktop (Atlas hosts Cloudflare credentials).",
    };
  }

  const provision = await ensureOwnerTunnelProvisioned(input.ownerPubkey);
  if (provision.status === "failed") {
    return { status: "failed", reason: provision.reason };
  }

  const hostname = intendedAgentAppHostname(input.agentName, input.ownerPubkey);
  const register = await atlasPost<{ tunnelUrl?: string }>(registerUrl, {
    ownerPubkey: input.ownerPubkey,
    hostname,
    localUrl: input.localUrl,
    agentName: input.agentName,
  });

  if (!register.ok) {
    return { status: "failed", reason: register.error };
  }

  const tunnelUrl = register.body.tunnelUrl?.trim();
  if (!tunnelUrl) {
    return {
      status: "failed",
      reason: "Atlas register response missing tunnelUrl",
    };
  }

  const verified = await verifyTunnelServesLocalOrigin({
    localUrl: input.localUrl,
    tunnelUrl,
  });
  if (verified.status === "failed") {
    return {
      status: "failed",
      reason: `Atlas reported success but tunnel verification failed: ${verified.reason}`,
    };
  }

  return { status: "registered", tunnelUrl };
}
