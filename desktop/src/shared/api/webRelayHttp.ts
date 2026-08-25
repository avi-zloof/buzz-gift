import { getIdentity, signWebRelayEvent } from "@/shared/api/tauriIdentity";
import type { RelayEvent } from "@/shared/api/types";
import {
  getWebRelayHttpUrl,
  getWebRelayWsUrl,
} from "@/shared/platform/webRelayConfig";
import {
  isPGatedFilterAuthorized,
  P_GATED_REJECTION_MESSAGE,
} from "@/shared/api/webRelayPgGate";

export { isPGatedFilterAuthorized, P_GATED_REJECTION_MESSAGE };

const NIP98_KIND = 27235;

async function assertOk(response: Response) {
  if (response.ok) {
    return;
  }
  const body = await response.text();
  throw new Error(body || `Request failed with ${response.status}`);
}

function canonicalRelayHttpOrigin(): string {
  return getWebRelayWsUrl().replace(/^ws/i, "http").replace(/\/+$/, "");
}

function relayFetchTarget(path: string): string {
  const base = getWebRelayHttpUrl().replace(/\/+$/, "");
  if (base) {
    return `${base}${path}`;
  }
  return nip98AuthUrl(path);
}

function wrapRelayFetchError(error: unknown, path: string): Error {
  if (error instanceof TypeError && /failed to fetch/i.test(error.message)) {
    return new Error(
      `relay unreachable: couldn't reach relay at ${relayFetchTarget(path)}`,
    );
  }
  return error instanceof Error ? error : new Error(String(error));
}

/** NIP-98 `u` tag — tenant host. Vite localhost proxy fetches same-origin but the relay still sees this URL (`changeOrigin`). */
function nip98AuthUrl(path: string): string {
  return `${canonicalRelayHttpOrigin()}${path}`;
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

async function nip98AuthHeader(
  url: string,
  method: string,
  body?: string,
): Promise<string> {
  const tags: string[][] = [
    ["u", url],
    ["method", method],
    ["nonce", crypto.randomUUID()],
  ];
  if (body !== undefined) {
    tags.push(["payload", await sha256Hex(body)]);
  }
  const authEvent = await signWebRelayEvent({
    kind: NIP98_KIND,
    content: "",
    tags,
  });
  return `Nostr ${btoa(JSON.stringify(authEvent))}`;
}

async function relayHttpHeaders(
  path: string,
  method: string,
  body?: BodyInit | null,
): Promise<Headers> {
  await getIdentity();
  const bodyText = typeof body === "string" ? body : undefined;
  const headers = new Headers();
  headers.set(
    "Authorization",
    await nip98AuthHeader(nip98AuthUrl(path), method, bodyText),
  );
  if (body && !headers.has("Content-Type")) {
    headers.set("Content-Type", "application/json");
  }
  return headers;
}

export async function webRelayJsonRequest<T>(
  path: string,
  init: RequestInit = {},
): Promise<T> {
  const method = init.method ?? "GET";
  const headers = await relayHttpHeaders(path, method, init.body);
  for (const [key, value] of new Headers(init.headers)) {
    headers.set(key, value);
  }

  let response: Response;
  try {
    response = await fetch(`${getWebRelayHttpUrl()}${path}`, {
      ...init,
      headers,
    });
  } catch (error) {
    throw wrapRelayFetchError(error, path);
  }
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
