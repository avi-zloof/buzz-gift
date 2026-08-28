#!/usr/bin/env node
/**
 * Publish kind:10100 app_url for an agent key (NIP-98 POST /events).
 *
 * Usage:
 *   node scripts/publish-agent-app-url.mjs <nsec-or-hex> <app_url> [channel_id...]
 *   node scripts/publish-agent-app-url.mjs --from-pid <pid> <app_url> [channel_id...]
 */
import { createHash } from "node:crypto";
import { execSync } from "node:child_process";
import { decode } from "nostr-tools/nip19";
import { finalizeEvent, getPublicKey } from "nostr-tools/pure";

const RELAY =
  process.env.BUZZ_RELAY_URL?.replace(/^ws/i, "https").replace(/\/+$/, "") ||
  "https://buzz2.aviz.co.il";

function parseSecret(raw) {
  const trimmed = raw.trim();
  if (trimmed.startsWith("nsec1")) {
    const decoded = decode(trimmed);
    if (decoded.type !== "nsec") throw new Error("invalid nsec");
    return decoded.data;
  }
  if (/^[0-9a-fA-F]{64}$/.test(trimmed)) {
    return Uint8Array.from(
      trimmed.match(/.{1,2}/g).map((b) => Number.parseInt(b, 16)),
    );
  }
  throw new Error("expected nsec1 or 64-char hex");
}

function secretFromPid(pid) {
  const out = execSync(`ps eww -p ${pid}`, { encoding: "utf8" });
  const match = out.match(/BUZZ_PRIVATE_KEY=([^\s]+)/);
  if (!match) throw new Error(`BUZZ_PRIVATE_KEY not found on pid ${pid}`);
  return parseSecret(match[1]);
}

function displayNameFromPid(pid) {
  const out = execSync(`ps eww -p ${pid}`, { encoding: "utf8" });
  const match = out.match(/BUZZ_ACP_DISPLAY_NAME=([^\s]+)/);
  return (
    match?.[1]?.trim() || process.env.AGENT_NAME?.trim() || "Tab-Proof-Agent"
  );
}

async function nip98Header(url, method, body, sk) {
  const payloadHash = createHash("sha256").update(body).digest("hex");
  const auth = finalizeEvent(
    {
      kind: 27235,
      tags: [
        ["u", url],
        ["method", method],
        ["payload", payloadHash],
      ],
      content: "",
      created_at: Math.floor(Date.now() / 1000),
    },
    sk,
  );
  return `Nostr ${Buffer.from(JSON.stringify(auth)).toString("base64")}`;
}

async function submitEvent(event, sk) {
  const body = JSON.stringify(event);
  const url = `${RELAY}/events`;
  const authorization = await nip98Header(url, "POST", body, sk);
  const resp = await fetch(url, {
    method: "POST",
    headers: {
      Authorization: authorization,
      "Content-Type": "application/json",
    },
    body,
  });
  const text = await resp.text();
  if (!resp.ok) {
    throw new Error(`${resp.status} ${text}`);
  }
  return text;
}

const args = process.argv.slice(2);
let secretArg;
let appUrl;
let channelIds;
let agentName;

if (args[0] === "--from-pid") {
  const pid = Number(args[1]);
  if (!pid) {
    console.error(
      "usage: publish-agent-app-url.mjs --from-pid <pid> <app_url> [channel_id...]",
    );
    process.exit(1);
  }
  secretArg = secretFromPid(pid);
  appUrl = args[2];
  channelIds = args.slice(3);
  agentName = displayNameFromPid(pid);
} else {
  [secretArg, appUrl, ...channelIds] = args;
}

if (!secretArg || !appUrl) {
  console.error(
    "usage: publish-agent-app-url.mjs <nsec|hex> <app_url> [channel_id...]\n" +
      "       publish-agent-app-url.mjs --from-pid <pid> <app_url> [channel_id...]",
  );
  process.exit(1);
}

const sk = typeof secretArg === "string" ? parseSecret(secretArg) : secretArg;
const pk = getPublicKey(sk);
const name = agentName || process.env.AGENT_NAME?.trim() || "Tab-Proof-Agent";
const channels =
  channelIds.length > 0 ? channelIds : ["a5825002-c093-59a7-b4d4-e83dac0a398f"];

const content = JSON.stringify({
  name,
  display_name: name,
  agent_type: "agent",
  channels,
  channel_ids: channels,
  capabilities: [],
  status: "online",
  respond_to: "anyone",
  respond_to_allowlist: [],
  app_url: appUrl,
});

const event = finalizeEvent(
  { kind: 10100, tags: [], content, created_at: Math.floor(Date.now() / 1000) },
  sk,
);

const result = await submitEvent(event, sk);
console.log(
  JSON.stringify(
    { pubkey: pk, name, app_url: appUrl, channels, result },
    null,
    2,
  ),
);
