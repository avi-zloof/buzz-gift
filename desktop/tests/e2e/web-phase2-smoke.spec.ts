import { expect, test } from "@playwright/test";
import fs from "node:fs";
import path from "node:path";

const APP_URL = "http://127.0.0.1:4173/app/";
const RELAY_URL = "wss://buzz2.aviz.co.il";
const BACKUP_PASSWORD = "phase2-smoke-pass";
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
  const filePath = path.join(SCREENSHOT_DIR, `INT-1279-${name}.png`);
  await page.screenshot({ path: filePath, fullPage: true });
  return filePath;
}

async function ensureWebUnlocked(page: import("@playwright/test").Page) {
  const locked = page.getByTestId("keyring-locked");
  if (!(await locked.isVisible().catch(() => false))) {
    return;
  }
  await page.getByTestId("web-identity-unlock-password").fill(BACKUP_PASSWORD);
  await page.getByTestId("web-identity-unlock-submit").click();
  await expect(locked).toHaveCount(0, { timeout: 30_000 });
}

async function bootWebClient(page: import("@playwright/test").Page) {
  await clearBrowserStorage(page);
  await page.waitForLoadState("networkidle");

  await expect(page.getByTestId("machine-onboarding-gate")).toBeVisible({
    timeout: 30_000,
  });
  await page.getByRole("button", { name: "Create a new identity key" }).click();
  await expect(page.getByTestId("onboarding-page-backup")).toBeVisible({
    timeout: 15_000,
  });
  await page.getByTestId("backup-options-link").click();
  await page.getByTestId("backup-option-password").click();
  await page.getByTestId("backup-passphrase-input").fill(BACKUP_PASSWORD);
  await page.getByTestId("encrypted-backup-create").click();
  await expect(
    page.getByRole("heading", { name: "Optionally, test your backup" }),
  ).toBeVisible({ timeout: 30_000 });
  await page.getByTestId("backup-return-to-onboarding").click();
  await page.getByTestId("onboarding-next").click();
  await expect(page.getByTestId("onboarding-page-2")).toBeVisible({
    timeout: 15_000,
  });
  await page.getByTestId("onboarding-setup-skip").click();
  await page.getByTestId("community-choice-join").click();
  await page.getByTestId("invite-redeem-input").fill(RELAY_URL);
  await page.getByTestId("invite-redeem-submit").click();
  await expect(page.getByTestId("community-apply-error")).toHaveCount(0, {
    timeout: 60_000,
  });
  await expect(page.getByTestId("machine-onboarding-gate")).toHaveCount(0, {
    timeout: 60_000,
  });

  await expect(page.getByTestId("community-onboarding-flow")).toBeVisible({
    timeout: 60_000,
  });
  await page.getByTestId("community-profile-name-key").fill("Web Phase2");
  await page.getByTestId("community-profile-next").click();
  await expect(
    page.getByRole("heading", { name: "Meet your starter team" }),
  ).toBeVisible({ timeout: 60_000 });
  await page.getByTestId("community-team-intro-enter").click();
  await expect(page.getByTestId("community-onboarding-flow")).toHaveCount(0, {
    timeout: 180_000,
  });
}

test.describe("INT-1279 web Phase 2 smoke", () => {
  test("agents directory → settings → message actions", async ({ page }) => {
    test.setTimeout(420_000);

    await bootWebClient(page);
    await saveScreenshot(page, "01-connected");

    await expect(page.getByTestId("sidebar-loading")).toHaveCount(0, {
      timeout: 120_000,
    });

    await page.getByTestId("open-agents-view").click();
    await expect(page.getByTestId("relay-agents-section")).toBeVisible({
      timeout: 60_000,
    });
    await saveScreenshot(page, "02-agents-directory");

    await page.getByTestId("open-settings").click();
    await page.getByTestId("profile-popover-settings").click();
    await expect(page.getByTestId("settings-nav-profile")).toBeVisible({
      timeout: 30_000,
    });
    await expect(page.getByTestId("settings-nav-appearance")).toBeVisible();
    await expect(page.getByTestId("settings-nav-notifications")).toBeVisible();
    await expect(page.getByTestId("settings-nav-mobile")).toHaveCount(0);
    await saveScreenshot(page, "03-settings-web");
    await page.keyboard.press("Escape");

    const generalChannel = page.getByTestId("channel-general");
    const channelLink = (await generalChannel
      .isVisible()
      .catch(() => false))
      ? generalChannel
      : page.locator('[data-testid^="channel-"]').nth(0);
    await expect(channelLink).toBeVisible({ timeout: 120_000 });
    await channelLink.click();

    await expect(page.getByTestId("message-composer")).toBeVisible({
      timeout: 30_000,
    });

    const marker = `web-phase2-${Date.now()}`;
    const composer = page.getByTestId("message-input");
    await composer.fill(marker);
    await composer.press("Enter");
    await expect(page.getByText(marker, { exact: false })).toBeVisible({
      timeout: 30_000,
    });
    await saveScreenshot(page, "04-message-sent");

    await page.getByTestId("open-search").click();
    await expect(page.getByTestId("search-dialog-input")).toBeVisible({
      timeout: 15_000,
    });
    await page.getByTestId("search-dialog-input").fill(marker);
    await expect(
      page.getByTestId("search-results").getByText(marker, { exact: false }),
    ).toBeVisible({
      timeout: 30_000,
    });
    await saveScreenshot(page, "05-search-hit");
  });
});
