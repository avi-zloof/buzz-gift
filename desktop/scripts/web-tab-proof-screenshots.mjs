#!/usr/bin/env node
/**
 * Seed web identity + community, open #general, screenshot Chat + App tabs.
 * Requires: pnpm run build:web && pnpm exec vite preview --mode web --host 127.0.0.1 --port 4175
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { decode } from "nostr-tools/nip19";
import { getPublicKey } from "nostr-tools/pure";
import { chromium } from "@playwright/test";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const OUT_DIR =
  process.argv[2] ||
  path.join(__dirname, "..", "test-results", "int1370-web-tabs");
const NSEC = fs
  .readFileSync(
    path.join(process.env.HOME, ".atrium/buzz-aviz-nsec-ONCE.txt"),
    "utf8",
  )
  .trim();
const PASSWORD = "buzzproof123";
const CHANNEL_ID = "a5825002-c093-59a7-b4d4-e83dac0a398f";
const RELAY_URL = "wss://buzz2.aviz.co.il";
const BASE = "http://127.0.0.1:4175";

fs.mkdirSync(OUT_DIR, { recursive: true });

const sk = decode(NSEC).data;
const pubkey = getPublicKey(sk);

const communities = JSON.stringify([
  {
    id: "buzz2-aviz",
    name: "buzz2",
    relayUrl: RELAY_URL,
    addedAt: new Date().toISOString(),
  },
]);

async function buildStoredRecord(secretKey, password) {
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const iterations = 600_000;
  const keyMaterial = await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(password),
    "PBKDF2",
    false,
    ["deriveKey"],
  );
  const aesKey = await crypto.subtle.deriveKey(
    { name: "PBKDF2", salt, iterations, hash: "SHA-256" },
    keyMaterial,
    { name: "AES-GCM", length: 256 },
    false,
    ["encrypt"],
  );
  const ciphertext = await crypto.subtle.encrypt(
    { name: "AES-GCM", iv },
    aesKey,
    new Uint8Array(secretKey),
  );
  const b64 = (bytes) => Buffer.from(bytes).toString("base64");
  return {
    version: 1,
    pubkey,
    salt: b64(salt),
    iv: b64(iv),
    ciphertext: b64(new Uint8Array(ciphertext)),
    kdf: { iterations, hash: "SHA-256" },
  };
}

async function seedWebSession(page, storedRecord) {
  await page.goto(`${BASE}/connect`, { waitUntil: "domcontentloaded" });
  await page.evaluate(
    async ({ communitiesJson, unlockPassword, record, pubkey, relayUrl }) => {
      localStorage.setItem("buzz-communities", communitiesJson);
      localStorage.setItem("buzz-active-community-id", "buzz2-aviz");
      localStorage.setItem("buzz-sso-session-unlock.v1", unlockPassword);
      localStorage.setItem("buzz-sso-display-name.v1", "Aviz Proof");
      localStorage.removeItem("buzz-sso-logged-out.v1");
      localStorage.setItem(`buzz-onboarding-complete.v1:${pubkey}`, "true");
      localStorage.setItem(
        `buzz-machine-onboarding-complete.v2:${pubkey}`,
        "true",
      );
      localStorage.setItem(
        `buzz-community-onboarding-complete.v1:${encodeURIComponent(relayUrl)}:${pubkey}`,
        "true",
      );
      await new Promise((resolve, reject) => {
        const open = indexedDB.open("buzz-web-keystore", 1);
        open.onupgradeneeded = () => {
          const db = open.result;
          if (!db.objectStoreNames.contains("identity")) {
            db.createObjectStore("identity");
          }
        };
        open.onsuccess = () => {
          const db = open.result;
          const tx = db.transaction("identity", "readwrite");
          tx.objectStore("identity").put(record, "primary");
          tx.oncomplete = () => resolve(undefined);
          tx.onerror = () => reject(tx.error);
        };
        open.onerror = () => reject(open.error);
      });
    },
    {
      communitiesJson: communities,
      unlockPassword: PASSWORD,
      record: storedRecord,
      pubkey,
      relayUrl: RELAY_URL,
    },
  );
}

async function main() {
  const storedRecord = await buildStoredRecord(sk, PASSWORD);
  const browser = await chromium.launch({ headless: true });
  const context = await browser.newContext({
    viewport: { width: 1280, height: 800 },
  });
  const page = await context.newPage();

  await seedWebSession(page, storedRecord);
  await page.goto(`${BASE}/app/channels/${CHANNEL_ID}`, {
    waitUntil: "domcontentloaded",
  });
  await page.waitForTimeout(8000);

  const generalLink = page
    .locator("[data-testid='channel-general'], a[href*='a5825002']")
    .first();
  if (await generalLink.isVisible().catch(() => false)) {
    await generalLink.click();
  } else {
    await page
      .getByRole("link", { name: /^general$/i })
      .click()
      .catch(() => {});
  }
  await page.waitForTimeout(10000);

  await page
    .waitForSelector("[data-testid='channel-agent-app-tabs']", {
      timeout: 30000,
    })
    .catch(() => {});

  const bodyText = await page.locator("body").innerText();
  fs.writeFileSync(
    path.join(OUT_DIR, "00-page-text.txt"),
    bodyText.slice(0, 5000),
  );

  const tabs = page.getByTestId("channel-agent-app-tabs");
  const hasTabs = await tabs.isVisible().catch(() => false);
  if (!hasTabs) {
    await page.screenshot({
      path: path.join(OUT_DIR, "00-no-tabs.png"),
      fullPage: true,
    });
    throw new Error("channel-agent-app-tabs not found");
  }

  await page.screenshot({ path: path.join(OUT_DIR, "01-chat-tab.png") });

  const googleTab = tabs.getByRole("button", { name: /google/i }).first();
  await googleTab.click();
  await page.waitForTimeout(2000);
  await page.screenshot({ path: path.join(OUT_DIR, "02-google-tab.png") });

  console.log(
    JSON.stringify(
      {
        outDir: OUT_DIR,
        channelId: CHANNEL_ID,
        channelName: "general",
        identityPubkey: pubkey,
        proofAgent:
          "6030ba48b757ff02096459c610a68ba71673c2437c17059741ca84cbee89b2c6",
        url: page.url(),
      },
      null,
      2,
    ),
  );
  await browser.close();
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
