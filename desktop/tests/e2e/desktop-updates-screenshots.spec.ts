import { expect, test, type Page } from "@playwright/test";

import { waitForAnimations } from "../helpers/animations";
import { installMockBridge } from "../helpers/bridge";
import { openSettings } from "../helpers/settings";

const OUTDIR = "test-results/desktop-updates";

test("capture: Settings Updates and About check for updates", async ({
  page,
}) => {
  await installMockBridge(page);
  await page.goto("/");
  await openSettings(page, "updates");

  const panel = page.getByTestId("settings-panel-updates");
  await expect(
    panel.getByRole("heading", { name: "Software Updates" }),
  ).toBeVisible();
  await expect(
    panel.getByRole("button", { name: "Check for Updates" }),
  ).toBeVisible();
  await expect(page.getByTestId("settings-version")).toContainText(
    "v0.0.0-e2e",
  );
  await expect(page.getByTestId("settings-check-for-updates")).toBeVisible();
  await expect(page.getByTestId("launch-update-prompt")).toHaveCount(0);

  await waitForAnimations(page);
  await page
    .getByTestId("settings-view")
    .screenshot({ path: `${OUTDIR}/settings-updates.png` });
  await page
    .getByTestId("settings-sidebar")
    .screenshot({ path: `${OUTDIR}/settings-about-check.png` });
});

test("capture: launch prompt when latest.json is ahead and updater is missing", async ({
  page,
}) => {
  await installMockBridge(page, {
    latestJsonVersion: "0.6.9",
    updaterUnavailable: true,
  });
  await page.goto("/");

  const prompt = page.getByTestId("launch-update-prompt");
  await expect(prompt).toBeVisible();
  await expect(prompt).toContainText("Update available");
  await expect(prompt).toContainText("0.6.9");
  await expect(page.getByTestId("eitan-install-command")).toContainText(
    "install-eitan-buzz.sh",
  );
  await expect(prompt).not.toContainText("GitHub");

  await waitForAnimations(page);
  await prompt.screenshot({ path: `${OUTDIR}/launch-update-prompt.png` });
});

test("Check for Updates still shows the Eitan install command when the plugin is missing", async ({
  page,
}) => {
  await installMockBridge(page, { updaterUnavailable: true });
  await page.goto("/");
  await openSettings(page, "updates");

  await page
    .getByTestId("settings-panel-updates")
    .getByRole("button", { name: "Check for Updates" })
    .click();

  const dialog = page.getByTestId("check-for-updates-dialog");
  await expect(dialog).toBeVisible();
  await expect(dialog.getByTestId("eitan-install-command")).toContainText(
    "curl -fsSL https://updates.aviz.co.il/assets/desktop-updates/install-eitan-buzz.sh | bash",
  );
  await expect(page.getByTestId("settings-panel-updates")).not.toContainText(
    "GitHub",
  );
});

async function emitCheckForUpdatesMenu(page: Page) {
  await page.evaluate(async () => {
    await window.__BUZZ_E2E_EMIT_TAURI_EVENT__?.("check-for-updates", null);
  });
}

test("Check for Updates menu shows an up-to-date dialog when versions match", async ({
  page,
}) => {
  await installMockBridge(page);
  await page.goto("/");
  await expect(page.getByTestId("app-sidebar")).toBeVisible();
  await expect(page.getByTestId("launch-update-prompt")).toHaveCount(0);

  await emitCheckForUpdatesMenu(page);

  const dialog = page.getByTestId("check-for-updates-dialog");
  await expect(dialog).toBeVisible();
  await expect(dialog).toContainText(
    "You're on the latest version (v0.0.0-e2e)",
  );
  await expect(dialog.getByRole("button", { name: "OK" })).toBeVisible();
  await expect(dialog.getByRole("button", { name: "Update Now" })).toHaveCount(
    0,
  );

  await dialog.getByRole("button", { name: "OK" }).click();
  await expect(dialog).toHaveCount(0);
});

test("Check for Updates menu shows Update available when published is newer", async ({
  page,
}) => {
  await installMockBridge(page, {
    updateAvailable: true,
    updateVersion: "0.7.2",
  });
  await page.goto("/");
  await expect(page.getByTestId("app-sidebar")).toBeVisible();

  await emitCheckForUpdatesMenu(page);

  const dialog = page.getByTestId("check-for-updates-dialog");
  await expect(dialog).toBeVisible();
  await expect(dialog).toContainText("Update available");
  await expect(dialog).toContainText("0.7.2");
  await expect(dialog.getByRole("button", { name: "Later" })).toBeVisible();
});
