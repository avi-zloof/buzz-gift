import { expect, test } from "@playwright/test";
import fs from "node:fs";
import path from "node:path";

const APP_URL = "http://127.0.0.1:4173/app/";
const RELAY_URL = "wss://buzz2.aviz.co.il";
const BACKUP_PASSWORD = "phase0-smoke-pass";
const SCREENSHOT_DIR = path.resolve(
  import.meta.dirname,
  "../../../docs/screenshots",
);

async function clearBrowserStorage(page: import("@playwright/test").Page) {
  await page.goto(APP_URL, { waitUntil: "domcontentloaded" });
  await page.evaluate(async () => {
    localStorage.clear();
    sessionStorage.clear();
    const databases = (await indexedDB.databases?.()) ?? [];
    await Promise.all(
      databases.map(
        (db) =>
          new Promise<void>((resolve, reject) => {
            if (!db.name) {
              resolve();
              return;
            }
            const request = indexedDB.deleteDatabase(db.name);
            request.onsuccess = () => resolve();
            request.onerror = () => reject(request.error);
            request.onblocked = () => resolve();
          }),
      ),
    );
  });
  await page.reload({ waitUntil: "domcontentloaded" });
}

async function saveScreenshot(
  page: import("@playwright/test").Page,
  name: string,
) {
  fs.mkdirSync(SCREENSHOT_DIR, { recursive: true });
  const filePath = path.join(SCREENSHOT_DIR, `INT-1275-${name}.png`);
  await page.screenshot({ path: filePath, fullPage: true });
  return filePath;
}

function watchRelayAuth(page: import("@playwright/test").Page) {
  const state = {
    authSent: false,
    authOk: false,
    wsOpened: false,
    frames: [] as string[],
  };

  page.on("websocket", (ws) => {
    if (!ws.url().startsWith("ws")) return;
    state.wsOpened = true;
    ws.on("framesent", (event) => {
      const payload = String(event.payload);
      state.frames.push(`SENT:${payload.slice(0, 200)}`);
      if (payload.includes('"AUTH"') || payload.startsWith('["AUTH"')) {
        state.authSent = true;
      }
    });
    ws.on("framereceived", (event) => {
      const payload = String(event.payload);
      state.frames.push(`RECV:${payload.slice(0, 200)}`);
      if (
        payload.startsWith('["OK"]') ||
        payload.startsWith('["OK",') ||
        payload.includes('"OK"')
      ) {
        state.authOk = true;
      }
    });
  });

  return state;
}

test.describe("INT-1275 web Phase 0 smoke", () => {
  test("create key → password → buzz2 AUTH → reload unlock", async ({
    page,
  }) => {
    test.setTimeout(180_000);

    const auth = watchRelayAuth(page);
    await clearBrowserStorage(page);

    await page.waitForLoadState("networkidle");

    await expect(page.getByTestId("machine-onboarding-gate")).toBeVisible({
      timeout: 30_000,
    });
    await expect(
      page.getByRole("button", { name: "Create a new identity key" }),
    ).toBeVisible();
    await expect(page.getByText("Start new identity")).toHaveCount(0);
    await saveScreenshot(page, "01-landing");

    await page.getByRole("button", { name: "Create a new identity key" }).click();
    await expect(page.getByTestId("onboarding-page-backup")).toBeVisible({
      timeout: 15_000,
    });
    await expect(page.getByTestId("onboarding-next")).toBeEnabled({
      timeout: 5_000,
    });
    await saveScreenshot(page, "02-backup-created");

    await page.getByTestId("backup-options-link").click();
    await expect(page.getByTestId("backup-option-password")).toBeVisible();
    await page.getByTestId("backup-option-password").click();
    await expect(page.getByTestId("backup-passphrase-input")).toBeVisible();

    await page.getByTestId("backup-passphrase-input").fill(BACKUP_PASSWORD);
    await page.getByTestId("encrypted-backup-create").click();
    await expect(
      page.getByRole("heading", { name: "Optionally, test your backup" }),
    ).toBeVisible({
      timeout: 30_000,
    });
    await saveScreenshot(page, "03-backup-password-saved");

    await page.getByTestId("backup-return-to-onboarding").click();
    await expect(page.getByTestId("onboarding-next")).toBeEnabled();
    await page.getByTestId("onboarding-next").click();

    await expect(page.getByTestId("onboarding-page-2")).toBeVisible({
      timeout: 15_000,
    });
    await expect(page.getByTestId("onboarding-acp-empty")).toBeVisible({
      timeout: 15_000,
    });
    await saveScreenshot(page, "04-harness-setup");
    await page.getByTestId("onboarding-setup-skip").click();
    await saveScreenshot(page, "05-setup-skipped");

    await expect(
      page.getByRole("button", { name: "Join a community" }),
    ).toBeVisible({ timeout: 30_000 });
    await page.getByTestId("community-choice-join").click();
    await page.getByTestId("invite-redeem-input").fill(RELAY_URL);
    await page.getByTestId("invite-redeem-submit").click();

    await expect(page.getByTestId("community-apply-error")).toHaveCount(0, {
      timeout: 90_000,
    });

    await expect
      .poll(
        () => auth.wsOpened && auth.authSent && auth.authOk,
        {
          message: `NIP-42 AUTH did not succeed. ws=${auth.wsOpened} sent=${auth.authSent} ok=${auth.authOk} frames=${auth.frames.slice(-8).join(" | ")}`,
          timeout: 90_000,
          intervals: [500, 1_000, 2_000],
        },
      )
      .toBe(true);

    await expect(page.getByTestId("machine-onboarding-gate")).toHaveCount(0, {
      timeout: 60_000,
    });
    await saveScreenshot(page, "06-connected");

    await page.reload({ waitUntil: "networkidle" });
    await expect(page.getByTestId("keyring-locked")).toBeVisible({
      timeout: 30_000,
    });
    await saveScreenshot(page, "07-locked-after-reload");

    await page.getByTestId("web-identity-unlock-password").fill(BACKUP_PASSWORD);
    await page.getByTestId("web-identity-unlock-submit").click();

    await expect(page.getByTestId("keyring-locked")).toHaveCount(0, {
      timeout: 30_000,
    });
    await expect(page.getByTestId("community-apply-error")).toHaveCount(0);
    await saveScreenshot(page, "08-unlocked");
  });
});
