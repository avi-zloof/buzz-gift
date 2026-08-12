import { expect, test } from "@playwright/test";
import { generateSecretKey } from "nostr-tools/pure";
import { nsecEncode } from "nostr-tools/nip19";
import fs from "node:fs";
import path from "node:path";
import {
  clearBrowserStorage,
  completeCommunityOnboarding,
  expectRelayAuth,
  joinBuzz2Community,
  watchRelayAuth,
} from "./webSmokeHelpers";

const BACKUP_PASSWORD = "phase0-smoke-pass";
const SCREENSHOT_DIR = path.resolve(
  import.meta.dirname,
  "../../../docs/screenshots",
);

async function saveScreenshot(
  page: import("@playwright/test").Page,
  name: string,
) {
  fs.mkdirSync(SCREENSHOT_DIR, { recursive: true });
  const filePath = path.join(SCREENSHOT_DIR, `INT-1275-${name}.png`);
  await page.screenshot({ path: filePath, fullPage: true });
  return filePath;
}

test.describe("INT-1275 web Phase 0 smoke", () => {
  test("create key → password → buzz2 AUTH → reload unlock", async ({
    page,
  }) => {
    test.setTimeout(240_000);

    const auth = watchRelayAuth(page);
    await clearBrowserStorage(page);
    await page.waitForLoadState("networkidle");

    await expect(page.getByTestId("machine-onboarding-gate")).toBeVisible({
      timeout: 120_000,
    });
    await expect(
      page.getByRole("button", { name: "Create a new identity key" }),
    ).toBeVisible();
    await expect(page.getByText("Start new identity")).toHaveCount(0);
    await saveScreenshot(page, "01-landing");

    await page.getByRole("button", { name: "Create a new identity key" }).click();
    await expect(page.getByTestId("onboarding-page-backup")).toBeVisible({
      timeout: 30_000,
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
      timeout: 60_000,
    });
    await saveScreenshot(page, "03-backup-password-saved");

    await page.getByTestId("backup-return-to-onboarding").click();
    await expect(page.getByTestId("onboarding-next")).toBeEnabled();
    await page.getByTestId("onboarding-next").click();

    await expect(page.getByTestId("onboarding-page-2")).toBeVisible({
      timeout: 30_000,
    });
    await expect(page.getByTestId("onboarding-acp-empty")).toBeVisible({
      timeout: 30_000,
    });
    await saveScreenshot(page, "04-harness-setup");
    await page.getByTestId("onboarding-setup-skip").click();
    await saveScreenshot(page, "05-setup-skipped");

    await joinBuzz2Community(page);
    await completeCommunityOnboarding(page, "Web Phase0");
    await expectRelayAuth(page, auth);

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

  test("import nsec → setup skip → buzz2 connect", async ({ page }) => {
    test.setTimeout(240_000);

    const importedNsec = nsecEncode(generateSecretKey());
    await clearBrowserStorage(page);
    await page.waitForLoadState("networkidle");

    await expect(page.getByTestId("machine-onboarding-gate")).toBeVisible({
      timeout: 120_000,
    });
    await page.getByRole("button", { name: "Use an existing key" }).click();
    await expect(page.getByTestId("nostr-import-nsec-input")).toBeVisible({
      timeout: 30_000,
    });
    await page.getByTestId("nostr-import-nsec-input").fill(importedNsec);
    await page.getByTestId("nostr-import-submit").click();

    await expect(page.getByTestId("onboarding-page-2")).toBeVisible({
      timeout: 30_000,
    });
    await page.getByTestId("onboarding-setup-skip").click();
    await saveScreenshot(page, "09-import-setup-skipped");

    await joinBuzz2Community(page);
    await expect(page.getByTestId("machine-onboarding-gate")).toHaveCount(0, {
      timeout: 60_000,
    });
    await saveScreenshot(page, "10-import-connected");
  });
});
