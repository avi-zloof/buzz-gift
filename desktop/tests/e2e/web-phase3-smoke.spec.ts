import { expect, test } from "@playwright/test";
import fs from "node:fs";
import path from "node:path";

import {
  bootWebClient,
  clearBrowserStorage,
  completeMachineOnboarding,
  expectStarterTeamImagesLoaded,
  expectWebSkipsCommunityJoinChoice,
  WEB_APP_URL,
} from "./webSmokeHelpers";

const BACKUP_PASSWORD = "int-1281-smoke-pass";
const SCREENSHOT_DIR = path.resolve(
  import.meta.dirname,
  "../../../docs/screenshots",
);

async function saveScreenshot(
  page: import("@playwright/test").Page,
  name: string,
) {
  fs.mkdirSync(SCREENSHOT_DIR, { recursive: true });
  const filePath = path.join(SCREENSHOT_DIR, `INT-1281-${name}.png`);
  await page.screenshot({ path: filePath, fullPage: true });
  return filePath;
}

test.describe("INT-1281 web browser completeness", () => {
  test("onboarding assets, harness skip, welcome not stuck", async ({ page }) => {
    test.setTimeout(540_000);

    await clearBrowserStorage(page);
    await page.waitForLoadState("networkidle");

    await completeMachineOnboarding(page, BACKUP_PASSWORD);
    await saveScreenshot(page, "01-harness-skipped");

    await expectWebSkipsCommunityJoinChoice(page);
    await expect(page.getByTestId("machine-onboarding-gate")).toHaveCount(0, {
      timeout: 60_000,
    });

    await expect(page.getByTestId("community-onboarding-flow")).toBeVisible({
      timeout: 120_000,
    });
    await page.getByTestId("community-profile-name-key").fill("Web1281");
    await page.getByTestId("community-profile-next").click();
    await expect(
      page.getByRole("heading", { name: "Meet your starter team" }),
    ).toBeVisible({ timeout: 120_000 });
    await expectStarterTeamImagesLoaded(page);
    await saveScreenshot(page, "02-starter-team-images");

    await page.getByTestId("community-team-intro-enter").click();
    await expect(page.getByTestId("community-onboarding-flow")).toHaveCount(0, {
      timeout: 180_000,
    });
    await saveScreenshot(page, "03-welcome-channel");

    await expect(page.getByTestId("message-composer")).toBeVisible({
      timeout: 120_000,
    });
    await expect(
      page.getByTestId("welcome-composer-setting-up-copy"),
    ).toHaveCount(0, { timeout: 15_000 });
    await expect(page.getByTestId("welcome-kickoff-stage")).toHaveCount(0);
  });

  test("full boot path still passes after INT-1281 fixes", async ({ page }) => {
    test.setTimeout(540_000);
    await bootWebClient(page, {
      backupPassword: BACKUP_PASSWORD,
      displayName: "Web1281 Boot",
    });
    await expect(page.getByTestId("message-composer")).toBeVisible({
      timeout: 120_000,
    });
    await page.goto(WEB_APP_URL);
    await expect(page.getByTestId("community-onboarding-flow")).toHaveCount(0);
  });
});
