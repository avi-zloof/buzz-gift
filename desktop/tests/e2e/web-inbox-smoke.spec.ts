import { expect, test } from "@playwright/test";
import { webcrypto } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import {
  finalizeEvent,
  generateSecretKey,
  getPublicKey,
} from "nostr-tools/pure";

import { waitForAnimations } from "../helpers/animations";
import { WEB_APP_URL, WEB_RELAY_URL } from "./webSmokeHelpers";

const BACKUP_PASSWORD = "int-1334-inbox-pass";
const SCREENSHOT_DIR = path.resolve(
  import.meta.dirname,
  "../../../test-results/screenshots",
);
const QUERY_URL = `${WEB_RELAY_URL.replace(/^ws/i, "http")}/query`;

type FeedQueryCapture = {
  status: number;
  contentType: string;
  body: unknown;
  postData: string;
};

function isHomeFeedQueryBody(postData: string): boolean {
  // Native-equivalent Home filters: mentions (40002 + forum kinds) or
  // needs-action (46010). Do not treat membership `#p` queries (39002) as feed.
  return (
    postData.includes("46010") ||
    (postData.includes("40002") && postData.includes("45001"))
  );
}

async function sha256Hex(text: string): Promise<string> {
  const digest = await webcrypto.subtle.digest(
    "SHA-256",
    new TextEncoder().encode(text),
  );
  return Buffer.from(digest).toString("hex");
}

async function nip98Header(
  url: string,
  method: string,
  body: string,
  secretKey: Uint8Array,
): Promise<string> {
  const tags: string[][] = [
    ["u", url],
    ["method", method],
    ["nonce", crypto.randomUUID()],
    ["payload", await sha256Hex(body)],
  ];
  const event = finalizeEvent(
    {
      kind: 27235,
      content: "",
      tags,
      created_at: Math.floor(Date.now() / 1000),
    },
    secretKey,
  );
  return `Nostr ${Buffer.from(JSON.stringify(event)).toString("base64")}`;
}

async function saveScreenshot(
  page: import("@playwright/test").Page,
  name: string,
) {
  fs.mkdirSync(SCREENSHOT_DIR, { recursive: true });
  const filePath = path.join(SCREENSHOT_DIR, `${name}.png`);
  await waitForAnimations(page);
  await page.screenshot({ path: filePath, fullPage: false });
  return filePath;
}

async function seedWebIdentity(page: import("@playwright/test").Page) {
  const secretKey = generateSecretKey();
  const pubkey = getPublicKey(secretKey);
  const secretHex = Buffer.from(secretKey).toString("hex");

  await page.goto(WEB_APP_URL, { waitUntil: "domcontentloaded" });
  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      await page.evaluate(
        async ({ secretHex, pubkey, password, relayUrl }) => {
          const secretKey = Uint8Array.from(
            (secretHex.match(/.{1,2}/g) ?? []).map((byte) =>
              Number.parseInt(byte, 16),
            ),
          );
          const salt = crypto.getRandomValues(new Uint8Array(16));
          const iv = crypto.getRandomValues(new Uint8Array(12));
          const keyMaterial = await crypto.subtle.importKey(
            "raw",
            new TextEncoder().encode(password),
            "PBKDF2",
            false,
            ["deriveKey"],
          );
          const aesKey = await crypto.subtle.deriveKey(
            {
              name: "PBKDF2",
              salt,
              iterations: 600_000,
              hash: "SHA-256",
            },
            keyMaterial,
            { name: "AES-GCM", length: 256 },
            false,
            ["encrypt"],
          );
          const ciphertext = new Uint8Array(
            await crypto.subtle.encrypt(
              { name: "AES-GCM", iv },
              aesKey,
              secretKey,
            ),
          );
          const toB64 = (bytes: Uint8Array) => {
            let binary = "";
            for (const byte of bytes) binary += String.fromCharCode(byte);
            return btoa(binary);
          };
          const record = {
            version: 1,
            pubkey,
            salt: toB64(salt),
            iv: toB64(iv),
            ciphertext: toB64(ciphertext),
            kdf: { iterations: 600_000, hash: "SHA-256" },
          };
          await new Promise<void>((resolve, reject) => {
            const open = indexedDB.open("buzz-web-keystore", 1);
            open.onupgradeneeded = () => {
              if (!open.result.objectStoreNames.contains("identity")) {
                open.result.createObjectStore("identity");
              }
            };
            open.onerror = () => reject(open.error);
            open.onsuccess = () => {
              const tx = open.result.transaction("identity", "readwrite");
              tx.oncomplete = () => resolve();
              tx.onerror = () => reject(tx.error);
              tx.objectStore("identity").put(record, "primary");
            };
          });
          const community = {
            id: crypto.randomUUID(),
            name: "buzz2",
            relayUrl,
            pubkey,
            addedAt: new Date().toISOString(),
          };
          localStorage.setItem("buzz-sso-session-unlock.v1", password);
          localStorage.setItem("buzz-communities", JSON.stringify([community]));
          localStorage.setItem("buzz-active-community-id", community.id);
          localStorage.setItem(`buzz-onboarding-complete.v1:${pubkey}`, "true");
          localStorage.setItem(
            `buzz-machine-onboarding-complete.v2:${pubkey}`,
            "true",
          );
          localStorage.setItem(
            `buzz-community-onboarding-complete.v1:${encodeURIComponent(relayUrl)}:${pubkey}`,
            "true",
          );
        },
        {
          secretHex,
          pubkey,
          password: BACKUP_PASSWORD,
          relayUrl: WEB_RELAY_URL,
        },
      );
      break;
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      if (
        !message.includes("Execution context was destroyed") ||
        attempt === 2
      ) {
        throw error;
      }
      await page.waitForLoadState("domcontentloaded");
    }
  }
  await page.goto(WEB_APP_URL, { waitUntil: "domcontentloaded" });
}

async function openWebInbox(page: import("@playwright/test").Page) {
  const inboxButton = page.getByTestId("open-home-view");
  await expect(inboxButton).toBeVisible({ timeout: 120_000 });
  await inboxButton.click();
  await expect(page.getByTestId("home-inbox")).toBeVisible({
    timeout: 60_000,
  });
  await expect(page.getByTestId("home-inbox-list")).toBeVisible();
}

test.describe("INT-1334 web Home inbox", () => {
  test("unmocked POST /query returns JSON feed events", async ({ request }) => {
    test.setTimeout(60_000);
    const secretKey = generateSecretKey();
    const pubkey = getPublicKey(secretKey);
    const filters = [
      {
        kinds: [9, 40002, 1, 45001, 45003],
        "#p": [pubkey],
        limit: 20,
      },
    ];
    const body = JSON.stringify(filters);
    const response = await request.post(QUERY_URL, {
      headers: {
        Authorization: await nip98Header(QUERY_URL, "POST", body, secretKey),
        "Content-Type": "application/json",
      },
      data: body,
    });
    expect(response.status()).toBe(200);
    expect(response.headers()["content-type"] ?? "").toMatch(
      /application\/json/i,
    );
    const payload = (await response.json()) as unknown;
    expect(Array.isArray(payload)).toBe(true);
  });

  test("shows home-inbox after a live web boot", async ({ page }) => {
    test.setTimeout(540_000);
    await seedWebIdentity(page);
    await expect(page.getByTestId("connect-sso-page")).toHaveCount(0, {
      timeout: 60_000,
    });

    const feedQueries: FeedQueryCapture[] = [];
    const pending: Promise<void>[] = [];

    page.on("response", (response) => {
      const request = response.request();
      if (request.method() !== "POST") return;
      if (!response.url().includes("/query")) return;
      const postData = request.postData() ?? "";
      if (!postData.includes('"#p"') || !isHomeFeedQueryBody(postData)) return;
      pending.push(
        response
          .json()
          .then((body) => {
            feedQueries.push({
              status: response.status(),
              contentType: response.headers()["content-type"] ?? "",
              body,
              postData,
            });
          })
          .then(() => undefined)
          .catch(() => undefined),
      );
    });

    const workflows = page.getByTestId("open-workflows-view");
    if (await workflows.isVisible().catch(() => false)) {
      await workflows.click();
    }

    await openWebInbox(page);
    await expect(page.getByTestId("web-home-landing")).toHaveCount(0);

    await expect
      .poll(
        async () => {
          await Promise.all(pending);
          return feedQueries.length;
        },
        {
          message: "Expected an unmocked POST /query for the Home feed",
          timeout: 60_000,
        },
      )
      .toBeGreaterThan(0);

    const hit = feedQueries[0];
    expect(hit.status).toBe(200);
    expect(hit.contentType).toMatch(/application\/json/i);
    expect(Array.isArray(hit.body)).toBe(true);

    const inboxItem = page.locator('[data-testid^="home-inbox-item-"]').first();
    if ((await inboxItem.count()) > 0) {
      await inboxItem.click();
      await expect(page.getByTestId("home-inbox-detail")).toBeVisible({
        timeout: 30_000,
      });
      await saveScreenshot(page, "INT-1334-web-inbox-selected");
    } else {
      await expect(page.getByTestId("home-inbox-list")).toContainText(
        "No activity yet",
      );
      await saveScreenshot(page, "INT-1334-web-inbox-empty");
    }

    await saveScreenshot(page, "INT-1334-web-inbox-list");
  });
});
