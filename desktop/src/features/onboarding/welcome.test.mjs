import assert from "node:assert/strict";
import test from "node:test";

import {
  collapseDuplicatePrivateWelcomeChannels,
  consumePendingWelcomeChannel,
  ensureStarterChannels,
  ensureWelcomeChannel,
  findPrivateWelcomeChannel,
  hasEnsuredWelcomeChannel,
  isWelcomeExperienceChannel,
  markWelcomeChannelEnsured,
  pickCanonicalPrivateWelcomeChannel,
  rememberPendingWelcomeChannel,
  starterWelcomeNeedsLegacyRename,
  WELCOME_CHANNEL_DESCRIPTION,
  WELCOME_CHANNEL_NAME,
} from "./welcome.ts";

function makeChannel(overrides = {}) {
  return {
    id: "welcome-channel",
    name: WELCOME_CHANNEL_NAME,
    channelType: "stream",
    visibility: "private",
    description: WELCOME_CHANNEL_DESCRIPTION,
    topic: null,
    purpose: null,
    memberCount: 1,
    memberPubkeys: ["current-user"],
    lastMessageAt: null,
    archivedAt: null,
    participants: [],
    participantPubkeys: [],
    isMember: true,
    ttlSeconds: null,
    ttlDeadline: null,
    ...overrides,
  };
}

function installWindowSessionStorage() {
  const storage = new Map();
  const previousWindow = globalThis.window;

  globalThis.window = {
    sessionStorage: {
      getItem(key) {
        return storage.get(key) ?? null;
      },
      setItem(key, value) {
        storage.set(key, String(value));
      },
      removeItem(key) {
        storage.delete(key);
      },
    },
    localStorage: {
      getItem(key) {
        return storage.get(key) ?? null;
      },
      setItem(key, value) {
        storage.set(key, String(value));
      },
    },
  };

  return {
    restore() {
      if (previousWindow === undefined) {
        delete globalThis.window;
      } else {
        globalThis.window = previousWindow;
      }
    },
  };
}

test("ensureWelcomeChannel creates a private Welcome channel when one is missing", async () => {
  const createdChannel = makeChannel();
  const createInputs = [];

  const result = await ensureWelcomeChannel({
    getChannels: async () => [],
    createChannel: async (input) => {
      createInputs.push(input);
      return createdChannel;
    },
  });

  assert.equal(result, createdChannel);
  assert.deepEqual(createInputs, [
    {
      name: WELCOME_CHANNEL_NAME,
      channelType: "stream",
      visibility: "private",
      description: WELCOME_CHANNEL_DESCRIPTION,
    },
  ]);
});

test("ensureWelcomeChannel replaces existing Welcome in forced-fresh development mode", async () => {
  const existingChannel = makeChannel({ id: "old-welcome" });
  const calls = [];

  const result = await ensureWelcomeChannel(
    {
      getChannels: async () => [existingChannel],
      deleteChannel: async (channelId) => {
        calls.push(["delete", channelId]);
      },
      createChannel: async () => {
        calls.push(["create"]);
        return makeChannel({ id: "fresh-welcome" });
      },
    },
    { replaceExisting: true },
  );

  assert.equal(result.id, "fresh-welcome");
  assert.deepEqual(calls, [["delete", "old-welcome"], ["create"]]);
});

test("ensureWelcomeChannel clears ttl on an existing ephemeral Welcome channel", async () => {
  const existingChannel = makeChannel({
    description:
      "A private ephemeral channel for getting oriented in this community.",
    id: "existing-welcome",
    ttlDeadline: "2026-06-11T00:00:00.000Z",
    ttlSeconds: 86400,
  });
  const updateInputs = [];

  const result = await ensureWelcomeChannel({
    getChannels: async () => [existingChannel],
    updateChannel: async (input) => {
      updateInputs.push(input);
      return makeChannel({
        description: input.description,
        id: input.channelId,
        ttlDeadline: null,
        ttlSeconds: null,
      });
    },
    createChannel: async () => makeChannel({ id: "created-welcome" }),
  });

  assert.equal(result.id, "existing-welcome");
  assert.equal(result.ttlSeconds, null);
  assert.deepEqual(updateInputs, [
    {
      channelId: "existing-welcome",
      description: WELCOME_CHANNEL_DESCRIPTION,
      ttlSeconds: null,
    },
  ]);
});

test("ensureWelcomeChannel reuses an existing private solo-member Welcome channel", async () => {
  const existingChannel = makeChannel({ id: "existing-welcome" });
  let createCalls = 0;

  const result = await ensureWelcomeChannel({
    getChannels: async () => [existingChannel],
    createChannel: async () => {
      createCalls += 1;
      return makeChannel({ id: "created-welcome" });
    },
  });

  assert.equal(result, existingChannel);
  assert.equal(createCalls, 0);
});

test("ensureWelcomeChannel reuses a Welcome channel with the guide bot", async () => {
  const existingChannel = makeChannel({
    id: "existing-welcome",
    memberCount: 2,
    memberPubkeys: ["current-user", "guide-agent"],
  });
  let createCalls = 0;

  const result = await ensureWelcomeChannel(
    {
      getChannels: async () => [existingChannel],
      createChannel: async () => {
        createCalls += 1;
        return makeChannel({ id: "created-welcome" });
      },
    },
    {
      allowedMemberPubkeys: ["guide-agent"],
    },
  );

  assert.equal(result, existingChannel);
  assert.equal(createCalls, 0);
});

test("ensureWelcomeChannel uses member details to allow bot-only extras", async () => {
  const existingChannel = makeChannel({
    id: "existing-welcome",
    memberCount: 2,
    memberPubkeys: ["current-user", "guide-agent"],
  });
  let createCalls = 0;

  const result = await ensureWelcomeChannel({
    getChannels: async () => [existingChannel],
    getChannelMembers: async () => [
      { pubkey: "current-user", role: "owner", isAgent: false },
      { pubkey: "guide-agent", role: "bot", isAgent: true },
    ],
    createChannel: async () => {
      createCalls += 1;
      return makeChannel({ id: "created-welcome" });
    },
  });

  assert.equal(result, existingChannel);
  assert.equal(createCalls, 0);
});

test("findPrivateWelcomeChannel ignores open or shared Welcome channels", () => {
  assert.equal(
    findPrivateWelcomeChannel([
      makeChannel({ id: "open-welcome", visibility: "open" }),
      makeChannel({
        id: "shared-private-welcome",
        memberCount: 2,
        memberPubkeys: ["current-user", "other-user"],
      }),
    ]),
    null,
  );
});

test("ensureWelcomeChannel reuses a shared Welcome instead of creating another", async () => {
  const sharedWelcome = makeChannel({
    id: "shared-private-welcome",
    memberCount: 2,
    memberPubkeys: ["current-user", "other-user"],
  });
  let createCalls = 0;

  const result = await ensureWelcomeChannel({
    getChannels: async () => [sharedWelcome],
    createChannel: async () => {
      createCalls += 1;
      return makeChannel({ id: "created-welcome" });
    },
  });

  assert.equal(result, sharedWelcome);
  assert.equal(createCalls, 0);
});

test("ensureWelcomeChannel prefers a solo Welcome when extras already exist", async () => {
  const olderShared = makeChannel({
    id: "older-shared",
    lastMessageAt: "2026-08-09T12:00:00.000Z",
    memberCount: 2,
    memberPubkeys: ["current-user", "other-user"],
  });
  const solo = makeChannel({
    id: "solo-welcome",
    lastMessageAt: "2026-08-16T12:00:00.000Z",
  });
  let createCalls = 0;

  const result = await ensureWelcomeChannel({
    getChannels: async () => [olderShared, solo],
    createChannel: async () => {
      createCalls += 1;
      return makeChannel({ id: "created-welcome" });
    },
  });

  assert.equal(result, solo);
  assert.equal(createCalls, 0);
});

test("pickCanonicalPrivateWelcomeChannel prefers solo then latest activity", () => {
  const shared = makeChannel({
    id: "shared",
    lastMessageAt: "2026-08-20T00:00:00.000Z",
    memberCount: 2,
    memberPubkeys: ["current-user", "other-user"],
  });
  const olderSolo = makeChannel({
    id: "older-solo",
    lastMessageAt: "2026-08-10T00:00:00.000Z",
  });
  const newerSolo = makeChannel({
    id: "newer-solo",
    lastMessageAt: "2026-08-16T00:00:00.000Z",
  });

  assert.equal(
    pickCanonicalPrivateWelcomeChannel([shared, olderSolo, newerSolo])?.id,
    "newer-solo",
  );
});

test("collapseDuplicatePrivateWelcomeChannels hides all private Welcome channels", () => {
  const general = makeChannel({
    id: "general",
    name: "general",
    visibility: "open",
  });
  const shared = makeChannel({
    id: "shared-welcome",
    memberCount: 2,
    memberPubkeys: ["current-user", "other-user"],
  });
  const solo = makeChannel({ id: "solo-welcome" });

  assert.deepEqual(
    collapseDuplicatePrivateWelcomeChannels([general, shared, solo]).map(
      (channel) => channel.id,
    ),
    ["general"],
  );
});

test("pending Welcome channel is consumed only after it appears in the channel list", () => {
  const { restore } = installWindowSessionStorage();
  try {
    rememberPendingWelcomeChannel("welcome-channel");

    assert.equal(consumePendingWelcomeChannel(new Set(["general"])), null);
    assert.equal(
      consumePendingWelcomeChannel(new Set(["general", "welcome-channel"])),
      "welcome-channel",
    );
    assert.equal(
      consumePendingWelcomeChannel(new Set(["general", "welcome-channel"])),
      null,
    );
  } finally {
    restore();
  }
});

test("Welcome ensured marker is scoped to the current identity and community", () => {
  const { restore } = installWindowSessionStorage();
  try {
    markWelcomeChannelEnsured("pubkey-a", "wss://community-a.example");

    assert.equal(
      hasEnsuredWelcomeChannel("pubkey-a", "wss://community-a.example"),
      true,
    );
    assert.equal(
      hasEnsuredWelcomeChannel("pubkey-a", "wss://community-b.example"),
      false,
    );
    assert.equal(
      hasEnsuredWelcomeChannel("pubkey-b", "wss://community-a.example"),
      false,
    );
    assert.equal(hasEnsuredWelcomeChannel("pubkey-a", null), false);
    assert.equal(
      hasEnsuredWelcomeChannel(null, "wss://community-a.example"),
      false,
    );
  } finally {
    restore();
  }
});

test("ensureStarterChannels reuses existing open starter channels", async () => {
  const general = makeChannel({
    id: "general-channel",
    name: "general",
    visibility: "open",
  });
  const welcomeEveryone = makeChannel({
    id: "welcome-everyone-channel",
    name: "Welcome",
    visibility: "open",
  });
  let ensureCalls = 0;

  const result = await ensureStarterChannels({
    getChannels: async () => [general, welcomeEveryone],
    ensureStarterChannels: async () => {
      ensureCalls += 1;
      return [];
    },
  });

  assert.equal(result.generalChannel, general);
  assert.equal(result.welcomeChannel, welcomeEveryone);
  assert.deepEqual(result.channels, [general, welcomeEveryone]);
  assert.equal(ensureCalls, 0);
});

test("ensureStarterChannels resumes when one starter channel is missing", async () => {
  const general = makeChannel({
    id: "general-channel",
    name: "general",
    visibility: "open",
  });
  const welcomeEveryone = makeChannel({
    id: "welcome-everyone-channel",
    name: "Welcome",
    visibility: "open",
  });
  let ensureCalls = 0;

  const result = await ensureStarterChannels({
    getChannels: async () => [general],
    ensureStarterChannels: async () => {
      ensureCalls += 1;
      return [general, welcomeEveryone];
    },
  });

  assert.equal(result.generalChannel, general);
  assert.equal(result.welcomeChannel, welcomeEveryone);
  assert.deepEqual(result.channels, [general, welcomeEveryone]);
  assert.equal(ensureCalls, 1);
});

test("isWelcomeExperienceChannel matches shared starter Welcome only", () => {
  assert.equal(
    isWelcomeExperienceChannel(
      makeChannel({ name: "Welcome", visibility: "open" }),
    ),
    true,
  );
  assert.equal(
    isWelcomeExperienceChannel(
      makeChannel({ name: "welcome-everyone", visibility: "open" }),
    ),
    true,
  );
  assert.equal(
    isWelcomeExperienceChannel(
      makeChannel({ name: "Welcome-Everyone", visibility: "open" }),
    ),
    true,
  );
  assert.equal(isWelcomeExperienceChannel(makeChannel()), false);
  assert.equal(
    isWelcomeExperienceChannel(
      makeChannel({ name: "welcome-everyone", visibility: "private" }),
    ),
    false,
  );
  assert.equal(
    isWelcomeExperienceChannel(
      makeChannel({ name: "general", visibility: "open" }),
    ),
    false,
  );
  assert.equal(isWelcomeExperienceChannel(null), false);
});

test("findStarterChannels matches legacy welcome-everyone display name", async () => {
  const general = makeChannel({
    id: "general-channel",
    name: "general",
    visibility: "open",
  });
  const welcomeEveryone = makeChannel({
    id: "welcome-everyone-channel",
    name: "welcome-everyone",
    visibility: "open",
  });
  let ensureCalls = 0;

  const result = await ensureStarterChannels({
    getChannels: async () => [general, welcomeEveryone],
    ensureStarterChannels: async () => {
      ensureCalls += 1;
      return [
        general,
        makeChannel({
          id: "welcome-everyone-channel",
          name: "Welcome",
          visibility: "open",
        }),
      ];
    },
  });

  assert.equal(ensureCalls, 1);
  assert.equal(result.welcomeChannel.name, "Welcome");
});

test("ensureStarterChannels invokes ensure when legacy welcome-everyone name remains", async () => {
  const general = makeChannel({
    id: "general-channel",
    name: "general",
    visibility: "open",
  });
  const legacyWelcome = makeChannel({
    id: "welcome-everyone-channel",
    name: "welcome-everyone",
    visibility: "open",
  });
  let ensureCalls = 0;

  const result = await ensureStarterChannels({
    getChannels: async () => [general, legacyWelcome],
    ensureStarterChannels: async () => {
      ensureCalls += 1;
      return [general, legacyWelcome];
    },
  });

  assert.equal(ensureCalls, 1);
  assert.equal(result.generalChannel, general);
  assert.equal(result.welcomeChannel, legacyWelcome);
});

test("starterWelcomeNeedsLegacyRename is false once display name is Welcome", () => {
  assert.equal(
    starterWelcomeNeedsLegacyRename(
      makeChannel({ name: "welcome-everyone", visibility: "open" }),
    ),
    true,
  );
  assert.equal(
    starterWelcomeNeedsLegacyRename(
      makeChannel({ name: "Welcome", visibility: "open" }),
    ),
    false,
  );
});
