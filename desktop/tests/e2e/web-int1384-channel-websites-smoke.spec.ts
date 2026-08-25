import { expect, test } from "@playwright/test";
import fs from "node:fs";
import path from "node:path";

import { bootWebClient } from "./webSmokeHelpers";

const BACKUP_PASSWORD = "int-1384-web-pass";
const SCREENSHOT_DIR = path.resolve(
  import.meta.dirname,
  "../../../docs/screenshots",
);

async function saveScreenshot(
  page: import("@playwright/test").Page,
  name: string,
) {
  fs.mkdirSync(SCREENSHOT_DIR, { recursive: true });
  const filePath = path.join(SCREENSHOT_DIR, `INT-1384-${name}.png`);
  await page.screenshot({ path: filePath, fullPage: true });
  return filePath;
}

async function openFirstChannel(page: import("@playwright/test").Page) {
  await expect(page.getByTestId("sidebar-loading")).toHaveCount(0, {
    timeout: 120_000,
  });
  const generalChannel = page.getByTestId("channel-general");
  const channelLink = (await generalChannel.isVisible().catch(() => false))
    ? generalChannel
    : page.locator('[data-testid^="channel-"]').first();
  await expect(channelLink).toBeVisible({ timeout: 120_000 });
  await channelLink.click();
  await expect(page.getByTestId("message-composer")).toBeVisible({
    timeout: 60_000,
  });
}

async function openChannelManagement(page: import("@playwright/test").Page) {
  await page.getByTestId("channel-management-trigger").click();
  await expect(page.getByTestId("channel-management-sheet")).toBeVisible({
    timeout: 30_000,
  });
}

test.describe("INT-1384 web channel websites", () => {
  test("settings persist kind:40150 and header tabs embed URL", async ({
    page,
  }) => {
    test.setTimeout(540_000);

    const siteTitle = `Web Docs ${Date.now()}`;
    const siteUrl = "https://example.com";

    await bootWebClient(page, {
      backupPassword: BACKUP_PASSWORD,
      displayName: "Web1384",
    });
    await openFirstChannel(page);
    await saveScreenshot(page, "01-channel-chat");

    await openChannelManagement(page);
    await expect(page.getByTestId("channel-websites-settings")).toBeVisible({
      timeout: 30_000,
    });
    await saveScreenshot(page, "02-settings-websites");

    await page.getByTestId("channel-website-title-input").fill(siteTitle);
    await page.getByTestId("channel-website-url-input").fill(siteUrl);
    await page.getByTestId("channel-website-save").click();

    const websiteRow = page
      .locator("[data-testid^='channel-website-row-']")
      .filter({ hasText: siteTitle });
    await expect(websiteRow).toBeVisible({ timeout: 60_000 });
    const rowTestId = await websiteRow.getAttribute("data-testid");
    const websiteId = rowTestId?.replace("channel-website-row-", "") ?? "";
    expect(websiteId.length).toBeGreaterThan(0);

    await page.keyboard.press("Escape");
    await expect(page.getByTestId("channel-management-sheet")).toHaveCount(0, {
      timeout: 15_000,
    });

    await expect(page.getByTestId("channel-website-tabs")).toBeVisible({
      timeout: 30_000,
    });
    await expect(page.getByTestId(`channel-website-tab-${websiteId}`)).toBeVisible();
    await saveScreenshot(page, "03-header-tabs");

    await page.getByTestId(`channel-website-tab-${websiteId}`).click();
    await expect(page.getByTestId("channel-website-pane")).toBeVisible({
      timeout: 30_000,
    });
    await expect(page.getByTestId("channel-website-frame")).toHaveAttribute(
      "src",
      siteUrl,
    );
    await expect(page.getByTestId("message-composer")).toHaveCount(0);
    await saveScreenshot(page, "04-website-pane");

    await page.getByTestId("channel-surface-chat").click();
    await expect(page.getByTestId("message-composer")).toBeVisible({
      timeout: 30_000,
    });
    await expect(page.getByTestId("channel-website-pane")).toHaveCount(0);

    await openChannelManagement(page);
    await page
      .getByTestId(`channel-website-row-${websiteId}`)
      .getByRole("button", { name: `Remove ${siteTitle}` })
      .click();
    await expect(page.getByTestId(`channel-website-row-${websiteId}`)).toHaveCount(
      0,
      { timeout: 60_000 },
    );

    await page.keyboard.press("Escape");
    await expect(page.getByTestId("channel-website-tabs")).toHaveCount(0, {
      timeout: 30_000,
    });
  });
});
