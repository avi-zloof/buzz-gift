import assert from "node:assert/strict";
import test from "node:test";
import { QueryClient } from "@tanstack/react-query";

import { threadRepliesKey } from "./lib/messageQueryKeys.ts";
import {
  collectThreadAuxMessageIds,
  publishThreadRepliesThenHydrateAux,
} from "./useThreadReplies.ts";

const ROOT_ID = "1".repeat(64);
const REPLY_ID = "2".repeat(64);
const AUX_ID = "3".repeat(64);
const CHANNEL_ID = "channel-1";

function reply(id = REPLY_ID) {
  return {
    id,
    pubkey: "a".repeat(64),
    kind: 9,
    created_at: 1_700_000_000,
    content: "reply",
    tags: [["e", ROOT_ID]],
    sig: "sig",
  };
}

function reaction() {
  return {
    id: AUX_ID,
    pubkey: "b".repeat(64),
    kind: 7,
    created_at: 1_700_000_001,
    content: "+",
    tags: [
      ["e", REPLY_ID],
      ["h", CHANNEL_ID],
    ],
    sig: "sig",
  };
}

test("thread aux hydration includes the root when there are no replies", () => {
  assert.deepEqual(collectThreadAuxMessageIds(ROOT_ID, []), [ROOT_ID]);
});

test("thread aux hydration includes and deduplicates root and reply ids", () => {
  assert.deepEqual(
    collectThreadAuxMessageIds(ROOT_ID, [reply(), reply(ROOT_ID)]),
    [ROOT_ID, REPLY_ID],
  );
});

test("thread load publishes content replies before aux hydration finishes", async () => {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  const queryKey = threadRepliesKey(CHANNEL_ID, ROOT_ID);
  let releaseAux;
  const auxGate = new Promise((resolve) => {
    releaseAux = resolve;
  });
  const content = [reply()];

  const pending = publishThreadRepliesThenHydrateAux({
    queryClient,
    queryKey,
    channelId: CHANNEL_ID,
    threadRootId: ROOT_ID,
    replies: content,
    idsAtStart: new Set(),
    hydrateAux: async (_channelId, _rootId, replies) => {
      await auxGate;
      return [...replies, reaction()];
    },
  });

  const painted = queryClient.getQueryData(queryKey);
  assert.equal(painted?.length, 1);
  assert.equal(painted[0].id, REPLY_ID);

  releaseAux();
  const result = await pending;
  assert.equal(result.length, 2);
  assert.equal(result[1].id, AUX_ID);
  queryClient.clear();
});

test("thread load keeps in-flight live replies across the content paint", async () => {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  const queryKey = threadRepliesKey(CHANNEL_ID, ROOT_ID);
  const liveId = "4".repeat(64);
  const liveReply = reply(liveId);
  liveReply.created_at = 1_700_000_002;

  const result = await publishThreadRepliesThenHydrateAux({
    queryClient,
    queryKey,
    channelId: CHANNEL_ID,
    threadRootId: ROOT_ID,
    replies: [reply()],
    idsAtStart: new Set(),
    hydrateAux: async (_channelId, _rootId, replies) => {
      queryClient.setQueryData(queryKey, (current = []) => [
        ...current,
        liveReply,
      ]);
      return replies;
    },
  });

  assert.deepEqual(
    result.map((event) => event.id),
    [REPLY_ID, liveId],
  );
  queryClient.clear();
});
