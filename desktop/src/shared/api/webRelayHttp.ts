import { getIdentity } from "@/shared/api/tauriIdentity";
import type { RelayEvent } from "@/shared/api/types";
import { getWebRelayHttpUrl } from "@/shared/platform/webRelayConfig";
import {
  isPGatedFilterAuthorized,
  P_GATED_REJECTION_MESSAGE,
} from "@/shared/api/webRelayPgGate";

export { isPGatedFilterAuthorized, P_GATED_REJECTION_MESSAGE };

async function assertOk(response: Response) {
  if (response.ok) {
    return;
  }
  const body = await response.text();
  throw new Error(body || `Request failed with ${response.status}`);
}

async function relayHttpHeaders(body?: BodyInit | null): Promise<Headers> {
  const identity = await getIdentity();
  const headers = new Headers();
  headers.set("X-Pubkey", identity.pubkey);
  if (body && !headers.has("Content-Type")) {
    headers.set("Content-Type", "application/json");
  }
  return headers;
}

export async function webRelayJsonRequest<T>(
  path: string,
  init: RequestInit = {},
): Promise<T> {
  const headers = await relayHttpHeaders(init.body);
  for (const [key, value] of new Headers(init.headers)) {
    headers.set(key, value);
  }

  const response = await fetch(`${getWebRelayHttpUrl()}${path}`, {
    ...init,
    headers,
  });
  await assertOk(response);
  return response.json() as Promise<T>;
}

/** POST /query — returns raw Nostr events matching the filters. */
export async function webRelayQuery(
  filters: Array<Record<string, unknown>>,
): Promise<RelayEvent[]> {
  const identity = await getIdentity();
  if (
    !filters.every((filter) =>
      isPGatedFilterAuthorized(filter, identity.pubkey),
    )
  ) {
    throw new Error(P_GATED_REJECTION_MESSAGE);
  }

  return webRelayJsonRequest<RelayEvent[]>("/query", {
    method: "POST",
    body: JSON.stringify(filters),
  });
}

export type RelaySubmitResult = {
  event_id: string;
  accepted: boolean;
  message: string;
};

export async function webRelaySubmitSignedEvent(
  event: RelayEvent,
): Promise<RelaySubmitResult> {
  return webRelayJsonRequest<RelaySubmitResult>("/events", {
    method: "POST",
    body: JSON.stringify(event),
  });
}

const DIRECTORY_PAGE_SIZE = 500;

function advanceDirectoryCursor(
  filter: Record<string, unknown>,
  page: RelayEvent[],
) {
  const last = page[page.length - 1];
  if (!last) {
    return;
  }
  filter.until = last.created_at;
  filter.before_id = last.id;
}

/** Page through historical relay filters using composite `(until, before_id)`. */
export async function webRelayQueryAll(
  filter: Record<string, unknown>,
): Promise<RelayEvent[]> {
  const workingFilter: Record<string, unknown> = {
    ...filter,
    limit: DIRECTORY_PAGE_SIZE,
  };
  const all: RelayEvent[] = [];

  for (;;) {
    const page = await webRelayQuery([workingFilter]);
    const done = page.length < DIRECTORY_PAGE_SIZE;
    all.push(...page);
    if (done) {
      return all;
    }
    advanceDirectoryCursor(workingFilter, page);
  }
}
