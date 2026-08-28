import assert from "node:assert/strict";
import test from "node:test";

import {
  agentAppEnvVars,
  channelAgentAppTabLabel,
  isPolicyAgentAppUrl,
  isSafeAgentAppUrl,
  listChannelAgentApps,
  parseAgentAppEnv,
} from "./agentApp.ts";

const LUF = "16e073431aef82ae06d7ab95b104ffb03d6dc15e1c1f285d5b29a8d0b535ca12";
const OTHER = "aa".repeat(32);

function agent(overrides = {}) {
  return {
    pubkey: LUF,
    name: "Luf-Probe-828",
    envVars: {},
    backend: { type: "local" },
    ...overrides,
  };
}

test("parseAgentAppEnv reads the optional App env keys", () => {
  const parsed = parseAgentAppEnv({
    BUZZ_AGENT_APP: "1",
    BUZZ_AGENT_APP_TITLE: "Infra",
    BUZZ_AGENT_APP_LOCAL_URL: "http://127.0.0.1:8088",
    BUZZ_AGENT_APP_TUNNEL_URL: "https://example.trycloudflare.com",
  });
  assert.equal(parsed.configured, true);
  assert.equal(parsed.title, "Infra");
  assert.equal(parsed.localUrl, "http://127.0.0.1:8088");
  assert.equal(parsed.tunnelUrl, "https://example.trycloudflare.com");
});

test("lists a local managed agent that is a channel member", () => {
  const apps = listChannelAgentApps({
    managedAgents: [agent()],
    members: [
      {
        pubkey: LUF,
        role: "member",
        isAgent: false,
        joinedAt: "",
        displayName: "Luf-Probe-828",
      },
    ],
  });
  assert.equal(apps.length, 1);
  assert.equal(apps[0]?.name, "Luf-Probe-828");
  assert.equal(apps[0]?.tunnelUrl, null);
  assert.equal(apps[0]?.status, "pending");
});

test("does not pin a relay-only or non-member agent", () => {
  assert.deepEqual(
    listChannelAgentApps({
      managedAgents: [agent({ backend: { type: "remote" } })],
      members: [
        {
          pubkey: LUF,
          role: "bot",
          isAgent: true,
          joinedAt: "",
          displayName: "x",
        },
      ],
    }),
    [],
  );
  assert.deepEqual(
    listChannelAgentApps({
      managedAgents: [agent()],
      members: [
        {
          pubkey: OTHER,
          role: "bot",
          isAgent: true,
          joinedAt: "",
          displayName: "x",
        },
      ],
    }),
    [],
  );
});

test("drops trycloudflare from local tunnel env URLs", () => {
  const apps = listChannelAgentApps({
    managedAgents: [
      agent({
        envVars: {
          BUZZ_AGENT_APP: "1",
          BUZZ_AGENT_APP_TUNNEL_URL: "https://example.trycloudflare.com",
        },
      }),
    ],
    memberPubkeys: [LUF],
  });
  assert.equal(apps[0]?.tunnelUrl, null);
  assert.equal(apps[0]?.status, "pending");
});

test("only intranet https, public https, and loopback http app URLs are embeddable", () => {
  assert.equal(isPolicyAgentAppUrl("https://buzz-app-x.aviz.co.il"), true);
  assert.equal(isSafeAgentAppUrl("https://buzz-app-x.aviz.co.il/path"), true);
  assert.equal(isSafeAgentAppUrl("http://127.0.0.1:8088/"), true);
  assert.equal(isSafeAgentAppUrl("https://google.com"), true);
  assert.equal(isSafeAgentAppUrl("https://apps.example"), true);
  assert.equal(isSafeAgentAppUrl("https://example.trycloudflare.com"), false);
  assert.equal(isSafeAgentAppUrl("http://evil.example"), false);
  assert.equal(isSafeAgentAppUrl("javascript:alert(1)"), false);
});

test("agentAppEnvVars writes optional local URL", () => {
  assert.deepEqual(
    agentAppEnvVars({ title: "Infra", localUrl: "http://127.0.0.1:9" }),
    {
      BUZZ_AGENT_APP: "1",
      BUZZ_AGENT_APP_TITLE: "Infra",
      BUZZ_AGENT_APP_LOCAL_URL: "http://127.0.0.1:9",
    },
  );
});

test("lists relay agent profiles with app_url for any channel member role", () => {
  const apps = listChannelAgentApps({
    relayAgents: [
      {
        pubkey: LUF,
        name: "Luf-Probe-828",
        appUrl: "https://google.com",
      },
    ],
    members: [
      {
        pubkey: LUF,
        role: "member",
        isAgent: false,
        joinedAt: "",
        displayName: "Luf-Probe-828",
      },
    ],
  });
  assert.equal(apps.length, 1);
  assert.equal(apps[0]?.tunnelUrl, "https://google.com");
  assert.equal(apps[0]?.title, "Luf-Probe-828");
});

test("channelAgentAppTabLabel uses agent title for public URLs", () => {
  const apps = listChannelAgentApps({
    relayAgents: [
      { pubkey: LUF, name: "Luf-Probe-828", appUrl: "https://google.com" },
      { pubkey: OTHER, name: "google-agent", appUrl: "https://google.com" },
    ],
    members: [
      {
        pubkey: LUF,
        role: "bot",
        isAgent: true,
        joinedAt: "",
        displayName: "Luf-Probe-828",
      },
      {
        pubkey: OTHER,
        role: "bot",
        isAgent: true,
        joinedAt: "",
        displayName: "google-agent",
      },
    ],
  });
  assert.equal(channelAgentAppTabLabel(apps, apps[0]), "Luf-Probe-828");
  assert.equal(channelAgentAppTabLabel(apps, apps[1]), "google-agent");
});

test("ignores relay agents that are not channel members", () => {
  const apps = listChannelAgentApps({
    relayAgents: [
      {
        pubkey: LUF,
        name: "Luf-Probe-828",
        appUrl: "https://google.com",
      },
    ],
    members: [],
  });
  assert.equal(apps.length, 0);
});
