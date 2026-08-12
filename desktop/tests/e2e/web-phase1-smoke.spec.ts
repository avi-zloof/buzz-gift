import { expect, test } from "@playwright/test";
import fs from "node:fs";
import path from "node:path";

const APP_URL = "http://127.0.0.1:4173/app/";
const RELAY_URL = "wss://buzz2.aviz.co.il";
const BACKUP_PASSWORD = "phase1-smoke-pass";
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
  const filePath = path.join(SCREENSHOT_DIR, `INT-1276-${name}.png`);
  await page.screenshot({ path: filePath, fullPage: true });
  return filePath;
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
  await page.getByTestId("community-profile-name-key").fill("Web Smoke");
  await page.getByTestId("community-profile-next").click();
  await expect(
    page.getByRole("heading", { name: "Meet your starter team" }),
  ).toBeVisible({ timeout: 60_000 });
  await page.getByTestId("community-team-intro-enter").click();
  await expect(page.getByTestId("community-onboarding-flow")).toHaveCount(0, {
    timeout: 180_000,
  });
}

test.describe("INT-1276 web Phase 1 smoke", () => {
  test("onboarding → channel → send message", async ({ page }) => {
    test.setTimeout(360_000);

    await bootWebClient(page);
    await saveScreenshot(page, "01-connected");

    await expect(page.getByTestId("sidebar-loading")).toHaveCount(0, {
      timeout: 120_000,
    });

    const generalChannel = page.getByTestId("channel-general");
    const channelLink = (await generalChannel
      .isVisible()
      .catch(() => false))
      ? generalChannel
      : page.locator('[data-testid^="channel-"]').nth(0);
    await expect(channelLink).toBeVisible({ timeout: 120_000 });
    await channelLink.click();
    await saveScreenshot(page, "02-channel-open");

    await expect(page.getByTestId("message-composer")).toBeVisible({
      timeout: 30_000,
    });

    const marker = `web-phase1-${Date.now()}`;
    const composer = page.getByTestId("message-input");
    await composer.click();
    await composer.fill(marker);
    await composer.press("Enter");

    await expect(page.getByText(marker, { exact: false })).toBeVisible({
      timeout: 30_000,
    });
    await saveScreenshot(page, "03-message-sent");

    await page.waitForTimeout(2_000);
    await composer.click();
    await page.getByTestId("message-insert-mention").click();
    await expect(page.getByTestId("mention-autocomplete")).toBeVisible({
      timeout: 60_000,
    });
    const fizzSuggestion = page.getByTestId("mention-suggestion-Fizz");
    const agentSuggestion = page
      .locator('[data-testid^="mention-suggestion-"]')
      .filter({ has: page.getByTestId("mention-agent-icon") })
      .first();
    const anySuggestion = page
      .locator('[data-testid^="mention-suggestion-"]')
      .first();
    const suggestion = (await fizzSuggestion.isVisible().catch(() => false))
      ? fizzSuggestion
      : (await agentSuggestion.isVisible().catch(() => false))
        ? agentSuggestion
        : anySuggestion;
    await expect(suggestion).toBeVisible({ timeout: 30_000 });
    await suggestion.click();
    const agentPrompt = `web-phase1-agent-${Date.now()}`;
    await composer.press("End");
    await composer.type(` ${agentPrompt}`);
    await composer.press("Enter");
    await saveScreenshot(page, "04-agent-mention-sent");

    await expect(page.getByText(agentPrompt, { exact: false })).toBeVisible({
      timeout: 30_000,
    });
    await saveScreenshot(page, "04-agent-mention-sent");
  });
});
