import { expect, test } from "@playwright/test";
import fs from "node:fs";
import path from "node:path";
import {
  bootWebClient,
  clearBrowserStorage,
} from "./webSmokeHelpers";

const BACKUP_PASSWORD = "int1279-ui-screens";
const SCREENSHOT_DIR = path.resolve(
  import.meta.dirname,
  "../../../docs/screenshots",
);

test.use({ viewport: { width: 1280, height: 720 } });

async function saveScreenshot(
  page: import("@playwright/test").Page,
  filename: string,
  options?: { clip?: { x: number; y: number; width: number; height: number } },
) {
  fs.mkdirSync(SCREENSHOT_DIR, { recursive: true });
  const filePath = path.join(SCREENSHOT_DIR, filename);
  await page.screenshot({ path: filePath, fullPage: false, ...options });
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

test.describe("INT-1279 web UI screenshots", () => {
  test("capture web vs DMG comparison surfaces", async ({ browser }) => {
    test.setTimeout(900_000);

    const onboardingContext = await browser.newContext({
      viewport: { width: 1280, height: 720 },
    });
    const onboardingPage = await onboardingContext.newPage();
    await clearBrowserStorage(onboardingPage);
    await onboardingPage.waitForLoadState("networkidle");
    await expect(onboardingPage.getByTestId("machine-onboarding-gate")).toBeVisible(
      { timeout: 120_000 },
    );
    await saveScreenshot(onboardingPage, "INT-1279-ui-onboarding-create.png");
    await onboardingContext.close();

    const context = await browser.newContext({
      viewport: { width: 1280, height: 720 },
    });
    const page = await context.newPage();

    await bootWebClient(page, {
      backupPassword: BACKUP_PASSWORD,
      displayName: "Web UI Capture",
    });
    await expect(page.getByTestId("sidebar-loading")).toHaveCount(0, {
      timeout: 120_000,
    });

    await page.getByTestId("open-agents-view").click();
    await expect(page.getByTestId("relay-agents-section")).toBeVisible({
      timeout: 60_000,
    });
    await expect(
      page.getByTestId("web-agent-control-notice-directory"),
    ).toBeVisible({ timeout: 30_000 });
    await saveScreenshot(page, "INT-1279-ui-agents.png");

    await page.getByTestId("open-settings").click();
    await page.getByTestId("profile-popover-settings").click();
    await expect(page.getByTestId("settings-nav-profile")).toBeVisible({
      timeout: 30_000,
    });
    await saveScreenshot(page, "INT-1279-ui-settings.png");
    await page.keyboard.press("Escape");
    await page.keyboard.press("Escape");

    await openFirstChannel(page);
    const marker = `ui-capture-${Date.now()}`;
    const composer = page.getByTestId("message-input");
    await composer.fill(marker);
    await saveScreenshot(page, "INT-1279-ui-composer.png", {
      clip: { x: 256, y: 360, width: 1024, height: 360 },
    });
    await composer.press("Enter");
    await expect(page.getByText(marker, { exact: false })).toBeVisible({
      timeout: 60_000,
    });
    await saveScreenshot(page, "INT-1279-ui-channel.png");

    await saveScreenshot(page, "INT-1279-ui-sidebar.png", {
      clip: { x: 0, y: 0, width: 256, height: 720 },
    });

    await context.close();
  });
});
