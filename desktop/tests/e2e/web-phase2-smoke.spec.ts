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

async function openFirstChannel(page: import("@playwright/test").Page) {
  const generalChannel = page.getByTestId("channel-general");
  const channelLink = (await generalChannel.isVisible().catch(() => false))
    ? generalChannel
    : page.locator('[data-testid^="channel-"]').nth(0);
  await expect(channelLink).toBeVisible({ timeout: 120_000 });
  await channelLink.click();
  await expect(page.getByTestId("message-composer")).toBeVisible({
    timeout: 30_000,
  });
}

function messageRowForText(page: import("@playwright/test").Page, text: string) {
  return page.getByTestId("message-row").filter({ hasText: text }).last();
}

async function openMoreActionsMenu(
  page: import("@playwright/test").Page,
  messageId: string,
) {
  const row = page.locator(`[data-message-id="${messageId}"]`);
  await row.hover();
  await page.getByTestId(`more-actions-${messageId}`).click();
  await expect(page.locator('[role="menuitem"]').first()).toBeVisible({
    timeout: 10_000,
  });
}

async function sendChannelMessage(
  page: import("@playwright/test").Page,
  content: string,
) {
  const composer = page.getByTestId("message-input");
  await composer.fill(content);
  await composer.press("Enter");
  await expect(page.getByText(content, { exact: false })).toBeVisible({
    timeout: 30_000,
  });
}

test.describe("INT-1279 web Phase 2 smoke", () => {
  test("agents → settings → workflows → message actions", async ({ page }) => {
    test.setTimeout(540_000);

    await bootWebClient(page);
    await saveScreenshot(page, "01-connected");

    await expect(page.getByTestId("sidebar-loading")).toHaveCount(0, {
      timeout: 120_000,
    });

    await page.getByTestId("open-agents-view").click();
    await expect(page.getByTestId("relay-agents-section")).toBeVisible({
      timeout: 60_000,
    });
    await expect(
      page.getByTestId("web-agent-control-notice-directory"),
    ).toBeVisible();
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

    await page.getByTestId("open-workflows-view").click();
    await expect(page.getByTestId("workflows-view")).toBeVisible({
      timeout: 60_000,
    });
    await saveScreenshot(page, "03b-workflows-web");

    await openFirstChannel(page);

    const marker = `web-phase2-${Date.now()}`;
    await sendChannelMessage(page, marker);
    await saveScreenshot(page, "04-message-sent");

    const sentRow = messageRowForText(page, marker);
    const messageId = await sentRow.getAttribute("data-message-id");
    expect(messageId).toBeTruthy();

    const editedMarker = `${marker}-edited`;
    await openMoreActionsMenu(page, messageId!);
    await page.getByTestId(`edit-message-${messageId}`).click();
    await expect(page.getByTestId("edit-target")).toBeVisible({
      timeout: 10_000,
    });
    const composer = page.getByTestId("message-input");
    await composer.click();
    await page.keyboard.press("ControlOrMeta+A");
    await composer.fill(editedMarker);
    await composer.press("Enter");
    await expect(page.getByText(editedMarker, { exact: false })).toBeVisible({
      timeout: 30_000,
    });
    await saveScreenshot(page, "06-message-edited");

    const editedRow = messageRowForText(page, editedMarker);
    await editedRow.hover();
    const thumbsUp = editedRow.getByRole("button", { name: "React with +1" });
    const heart = editedRow.getByRole("button", { name: "React with heart" });
    const quickReaction = (await thumbsUp.isVisible().catch(() => false))
      ? thumbsUp
      : heart;
    await expect(quickReaction).toBeVisible({ timeout: 10_000 });
    await quickReaction.click();
    await expect(editedRow.getByTestId("message-reactions")).toBeVisible({
      timeout: 15_000,
    });
    await saveScreenshot(page, "07-reaction-added");

    const replyMarker = `${marker}-reply`;
    await editedRow.hover();
    await page.getByTestId(`reply-message-${messageId}`).click();
    await expect(page.getByTestId("reply-target")).toBeVisible({
      timeout: 10_000,
    });
    await composer.fill(replyMarker);
    await composer.press("Enter");
    await expect(page.getByText(replyMarker, { exact: false })).toBeVisible({
      timeout: 30_000,
    });
    await saveScreenshot(page, "08-thread-reply");

    await page.getByTestId("open-search").click();
    await expect(page.getByTestId("search-dialog-input")).toBeVisible({
      timeout: 15_000,
    });
    await page.getByTestId("search-dialog-input").fill(replyMarker);
    await expect(
      page
        .getByTestId("search-results")
        .getByText(replyMarker, { exact: false }),
    ).toBeVisible({
      timeout: 30_000,
    });
    await saveScreenshot(page, "05-search-hit");
    await page.keyboard.press("Escape");

    const replyRow = messageRowForText(page, replyMarker);
    const replyId = await replyRow.getAttribute("data-message-id");
    expect(replyId).toBeTruthy();
    await openMoreActionsMenu(page, replyId!);
    await page.getByTestId(`delete-message-${replyId}`).click();
    await expect(page.getByRole("alertdialog")).toBeVisible({
      timeout: 10_000,
    });
    await page
      .getByRole("alertdialog")
      .getByRole("button", { name: "Delete" })
      .click();
    await expect(replyRow).toHaveCount(0, { timeout: 30_000 });
    await saveScreenshot(page, "09-message-deleted");
  });
});
