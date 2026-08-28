import { decode, npubEncode, nsecEncode } from "nostr-tools/nip19";
import { getConversationKey, v2 as nip44v2 } from "nostr-tools/nip44";
import {
  finalizeEvent,
  generateSecretKey,
  getPublicKey,
  type EventTemplate,
} from "nostr-tools/pure";

import type { Identity, RelayEvent } from "@/shared/api/types";
import { truncatePubkey } from "@/shared/lib/pubkey";
import { readSsoDisplayName } from "@/shared/platform/ssoSessionStorage";

const IDB_NAME = "buzz-web-keystore";
const IDB_STORE = "identity";
const IDB_KEY = "primary";
const KDF_ITERATIONS = 600_000;

type StoredIdentityRecord = {
  version: 1;
  pubkey: string;
  salt: string;
  iv: string;
  ciphertext: string;
  kdf: { iterations: number; hash: "SHA-256" };
};

let sessionSecretKey: Uint8Array | null = null;
let identityLost = false;

function bytesToBase64(bytes: Uint8Array): string {
  let binary = "";
  for (const byte of bytes) {
    binary += String.fromCharCode(byte);
  }
  return btoa(binary);
}

function base64ToBytes(value: string): Uint8Array {
  const binary = atob(value);
  const bytes = new Uint8Array(binary.length);
  for (let index = 0; index < binary.length; index++) {
    bytes[index] = binary.charCodeAt(index);
  }
  return bytes;
}

function truncatedDisplayName(pubkeyHex: string): string {
  try {
    const npub = npubEncode(pubkeyHex);
    return truncatePubkey(npub);
  } catch {
    return truncatePubkey(pubkeyHex);
  }
}

function openIdentityDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(IDB_NAME, 1);
    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains(IDB_STORE)) {
        db.createObjectStore(IDB_STORE);
      }
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () =>
      reject(request.error ?? new Error("failed to open browser keystore"));
  });
}

async function readStoredRecord(): Promise<StoredIdentityRecord | null> {
  const db = await openIdentityDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(IDB_STORE, "readonly");
    const store = tx.objectStore(IDB_STORE);
    const request = store.get(IDB_KEY);
    request.onsuccess = () => {
      const value = request.result;
      resolve(
        value && typeof value === "object" && "pubkey" in value
          ? (value as StoredIdentityRecord)
          : null,
      );
    };
    request.onerror = () =>
      reject(request.error ?? new Error("failed to read browser keystore"));
  });
}

async function writeStoredRecord(record: StoredIdentityRecord): Promise<void> {
  const db = await openIdentityDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(IDB_STORE, "readwrite");
    tx.oncomplete = () => resolve();
    tx.onerror = () =>
      reject(tx.error ?? new Error("failed to write browser keystore"));
    tx.objectStore(IDB_STORE).put(record, IDB_KEY);
  });
}

async function deleteStoredRecord(): Promise<void> {
  const db = await openIdentityDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(IDB_STORE, "readwrite");
    tx.oncomplete = () => resolve();
    tx.onerror = () =>
      reject(tx.error ?? new Error("failed to clear browser keystore"));
    tx.objectStore(IDB_STORE).delete(IDB_KEY);
  });
}

function bufferSource(bytes: Uint8Array): ArrayBuffer {
  const copy = new Uint8Array(bytes);
  return copy.buffer;
}

async function deriveAesKey(
  password: string,
  salt: Uint8Array,
  iterations: number,
): Promise<CryptoKey> {
  const keyMaterial = await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(password),
    "PBKDF2",
    false,
    ["deriveKey"],
  );
  return crypto.subtle.deriveKey(
    {
      name: "PBKDF2",
      salt: bufferSource(salt),
      iterations,
      hash: "SHA-256",
    },
    keyMaterial,
    { name: "AES-GCM", length: 256 },
    false,
    ["encrypt", "decrypt"],
  );
}

async function encryptSecretKey(
  secretKey: Uint8Array,
  password: string,
): Promise<Omit<StoredIdentityRecord, "pubkey">> {
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const key = await deriveAesKey(password, salt, KDF_ITERATIONS);
  const ciphertext = await crypto.subtle.encrypt(
    { name: "AES-GCM", iv: bufferSource(iv) },
    key,
    bufferSource(secretKey),
  );
  return {
    version: 1,
    salt: bytesToBase64(salt),
    iv: bytesToBase64(iv),
    ciphertext: bytesToBase64(new Uint8Array(ciphertext)),
    kdf: { iterations: KDF_ITERATIONS, hash: "SHA-256" },
  };
}

async function decryptSecretKey(
  record: StoredIdentityRecord,
  password: string,
): Promise<Uint8Array> {
  const salt = base64ToBytes(record.salt);
  const ivBytes = base64ToBytes(record.iv);
  const ciphertextBytes = base64ToBytes(record.ciphertext);
  const key = await deriveAesKey(password, salt, record.kdf.iterations);
  const plaintext = await crypto.subtle.decrypt(
    {
      name: "AES-GCM",
      iv: bufferSource(ivBytes),
    },
    key,
    bufferSource(ciphertextBytes),
  );
  return new Uint8Array(plaintext);
}

function ensureSessionSecretKey(): Uint8Array {
  if (!sessionSecretKey) {
    sessionSecretKey = generateSecretKey();
  }
  return sessionSecretKey;
}

function setSessionSecretKey(secretKey: Uint8Array): void {
  sessionSecretKey = secretKey;
  identityLost = false;
}

function parseIncomingSecret(input: string): Uint8Array {
  const trimmed = input.trim();
  if (trimmed.startsWith("nsec1")) {
    const decoded = decode(trimmed);
    if (decoded.type !== "nsec") {
      throw new Error("invalid nsec");
    }
    return decoded.data;
  }
  if (/^[0-9a-fA-F]{64}$/.test(trimmed)) {
    const pairs = trimmed.match(/.{1,2}/g);
    if (!pairs) {
      throw new Error("invalid private key format");
    }
    return Uint8Array.from(pairs.map((byte) => Number.parseInt(byte, 16)));
  }
  throw new Error("invalid private key format");
}

export async function initBrowserKeystore(options?: {
  createEphemeral?: boolean;
}): Promise<void> {
  const stored = await readStoredRecord();
  if (stored) {
    return;
  }
  if (options?.createEphemeral === false) {
    return;
  }
  ensureSessionSecretKey();
}

export async function hasStoredBrowserIdentity(): Promise<boolean> {
  return (await readStoredRecord()) !== null;
}

export async function getBrowserIdentity(): Promise<Identity> {
  const stored = await readStoredRecord();
  const secretKey = sessionSecretKey;
  const pubkeyHex = secretKey ? getPublicKey(secretKey) : stored?.pubkey;
  if (!pubkeyHex) {
    throw new Error("browser keystore has no identity");
  }

  const displayName = readSsoDisplayName() ?? truncatedDisplayName(pubkeyHex);

  if (stored && !sessionSecretKey) {
    return {
      pubkey: pubkeyHex,
      displayName,
      storage: "browser-keystore",
      locked: true,
    };
  }

  return {
    pubkey: pubkeyHex,
    displayName,
    storage: stored ? "browser-keystore" : "ephemeral",
    lost: identityLost,
  };
}

export async function unlockBrowserIdentity(
  password: string,
): Promise<Identity> {
  const stored = await readStoredRecord();
  if (!stored) {
    throw new Error("no encrypted identity in browser keystore");
  }
  const secretKey = await decryptSecretKey(stored, password);
  if (getPublicKey(secretKey) !== stored.pubkey) {
    throw new Error("incorrect password");
  }
  setSessionSecretKey(secretKey);
  return getBrowserIdentity();
}

export async function getBrowserNsec(): Promise<string> {
  if (!sessionSecretKey) {
    throw new Error("browser identity is locked");
  }
  return nsecEncode(sessionSecretKey);
}

export async function importBrowserIdentity(
  nsec: string,
  password?: string,
): Promise<Identity> {
  const secretKey = parseIncomingSecret(nsec);
  setSessionSecretKey(secretKey);
  if (password && password.trim().length > 0) {
    await persistBrowserIdentityEncrypted(password);
  }
  return getBrowserIdentity();
}

export async function persistBrowserIdentity(): Promise<Identity> {
  if (!identityLost) {
    throw new Error("identity is not in a lost state");
  }
  if (!sessionSecretKey) {
    ensureSessionSecretKey();
  }
  identityLost = false;
  return getBrowserIdentity();
}

export async function persistBrowserIdentityEncrypted(
  password: string,
): Promise<Identity> {
  if (!sessionSecretKey) {
    throw new Error("no in-memory identity to persist");
  }
  const pubkey = getPublicKey(sessionSecretKey);
  const encrypted = await encryptSecretKey(sessionSecretKey, password);
  await writeStoredRecord({ pubkey, ...encrypted });
  identityLost = false;
  return getBrowserIdentity();
}

export async function signBrowserRelayEvent(input: {
  kind: number;
  content: string;
  createdAt?: number;
  tags: string[][];
}): Promise<RelayEvent> {
  if (!sessionSecretKey) {
    throw new Error("browser identity is locked");
  }
  const template: EventTemplate = {
    kind: input.kind,
    tags: input.tags,
    content: input.content,
    created_at: input.createdAt ?? Math.floor(Date.now() / 1000),
  };
  const signed = finalizeEvent(template, sessionSecretKey);
  return signed as RelayEvent;
}

export async function createBrowserAuthEvent(input: {
  challenge: string;
  relayUrl: string;
}): Promise<RelayEvent> {
  return signBrowserRelayEvent({
    kind: 22242,
    content: "",
    tags: [
      ["relay", input.relayUrl],
      ["challenge", input.challenge],
    ],
  });
}

export async function signOutBrowserIdentity(): Promise<void> {
  sessionSecretKey = null;
  identityLost = false;
  await deleteStoredRecord();
}

export async function resetBrowserIdentity(): Promise<Identity> {
  await deleteStoredRecord();
  sessionSecretKey = null;
  identityLost = true;
  ensureSessionSecretKey();
  return getBrowserIdentity();
}

export async function generateBrowserBackupPassphrase(
  words = 3,
  separator = " ",
): Promise<string> {
  const wordCount = Math.min(10, Math.max(3, words));
  const pool = [
    "amber",
    "anchor",
    "apple",
    "arrow",
    "atlas",
    "badge",
    "breeze",
    "candle",
    "canvas",
    "canyon",
    "cipher",
    "comet",
    "coral",
    "delta",
    "ember",
    "falcon",
    "forest",
    "galaxy",
    "harbor",
    "island",
    "jungle",
    "kernel",
    "ledger",
    "meadow",
    "mirror",
    "nebula",
    "orange",
    "pebble",
    "planet",
    "quartz",
    "rocket",
    "silver",
    "summit",
    "tunnel",
    "velvet",
    "violet",
    "window",
    "yellow",
    "zenith",
  ];
  const selected: string[] = [];
  for (let index = 0; index < wordCount; index++) {
    const randomIndex =
      crypto.getRandomValues(new Uint32Array(1))[0] % pool.length;
    selected.push(pool[randomIndex] ?? pool[0] ?? "buzz");
  }
  return selected.join(separator);
}

export async function createBrowserNcryptsecBackup(
  password: string,
): Promise<string> {
  if (password.length < 8) {
    throw new Error("passphrase must be at least 8 characters");
  }
  await persistBrowserIdentityEncrypted(password);
  return `browser-keystore:${(await readStoredRecord())?.pubkey ?? ""}`;
}

export async function saveBrowserNcryptsecCopy(
  ncryptsec: string,
): Promise<string | null> {
  const blob = new Blob([ncryptsec], { type: "text/plain" });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = "buzz-identity-backup.txt";
  anchor.click();
  URL.revokeObjectURL(url);
  return "download";
}

export async function nip44EncryptToSelfBrowser(
  plaintext: string,
): Promise<string> {
  ensureSessionSecretKey();
  const secretKey = sessionSecretKey as Uint8Array;
  const publicKey = getPublicKey(secretKey);
  const conversationKey = getConversationKey(secretKey, publicKey);
  return nip44v2.encrypt(plaintext, conversationKey);
}

export async function nip44DecryptFromSelfBrowser(
  ciphertext: string,
): Promise<string> {
  ensureSessionSecretKey();
  const secretKey = sessionSecretKey as Uint8Array;
  const publicKey = getPublicKey(secretKey);
  const conversationKey = getConversationKey(secretKey, publicKey);
  return nip44v2.decrypt(ciphertext, conversationKey);
}

export async function nip44DecryptFromOtherBrowser(
  otherPubkey: string,
  ciphertext: string,
): Promise<string> {
  ensureSessionSecretKey();
  const secretKey = sessionSecretKey as Uint8Array;
  const conversationKey = getConversationKey(secretKey, otherPubkey);
  return nip44v2.decrypt(ciphertext, conversationKey);
}

export async function nip44EncryptToOtherBrowser(
  otherPubkey: string,
  plaintext: string,
): Promise<string> {
  ensureSessionSecretKey();
  const secretKey = sessionSecretKey as Uint8Array;
  const conversationKey = getConversationKey(secretKey, otherPubkey);
  return nip44v2.encrypt(plaintext, conversationKey);
}

export async function verifyBrowserNcryptsecBackup(
  _ncryptsec: string,
  password: string,
): Promise<{
  pubkey: string;
  npub: string;
  matchesCurrentIdentity: boolean;
}> {
  const stored = await readStoredRecord();
  if (!stored) {
    throw new Error("no encrypted identity in browser keystore");
  }
  const secretKey = await decryptSecretKey(stored, password);
  const pubkey = getPublicKey(secretKey);
  const currentPubkey = sessionSecretKey
    ? getPublicKey(sessionSecretKey)
    : stored.pubkey;
  return {
    pubkey,
    npub: npubEncode(pubkey),
    matchesCurrentIdentity: pubkey === currentPubkey,
  };
}
