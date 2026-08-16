/**
 * E2E tests for the destructive sign-out confirmation flow.
 *
 * Signing out wipes the identity key and all local data, so the dialog gates
 * "Delete My Data" behind two explicit steps:
 *   1. backup — check "I have saved my private key"
 *   2. typed confirmation — type the exact phrase "wipe all my data"
 */
import { expect, type Page, test } from "@playwright/test";

import { installMockBridge } from "../helpers/bridge";
import { openSettings } from "../helpers/settings";

const CONFIRM_PHRASE = "wipe all my data";

async function revealDeleteMyData(page: Page) {
  const toggle = page.getByTestId("web-delete-data-toggle");
  if (await toggle.isVisible()) {
    const label = (await toggle.textContent()) ?? "";
    if (label.includes("Delete my data")) {
      await toggle.click();
    }
  }
}

async function openSignOutDialog(page: Page) {
  await openSettings(page, "profile");
  const section = page.getByTestId("settings-signout");
  await section.scrollIntoViewIfNeeded();
  await revealDeleteMyData(page);
  await page.getByTestId("signout-open-dialog").click();
  await expect(page.getByRole("alertdialog")).toBeVisible({ timeout: 5_000 });
}

test("primary log out returns to the SSO screen", async ({ page }) => {
  await installMockBridge(page);
  await page.goto("/");
  await openSettings(page, "profile");
  const section = page.getByTestId("settings-signout");
  await section.scrollIntoViewIfNeeded();
  await expect(section.getByTestId("web-logout")).toBeVisible();
  await section.getByTestId("web-logout").click();
  await expect(page.getByTestId("connect-sso-page")).toBeVisible();
  await expect(page.getByTestId("connect-sso-email")).toBeVisible();
});

test("delete button unlocks only after backup + typed phrase", async ({
  page,
}) => {
  await installMockBridge(page);
  await page.goto("/");
  await openSignOutDialog(page);

  const deleteButton = page.getByTestId("signout-confirm");
  const backupCheckbox = page.getByTestId("signout-backup-confirm");
  const phraseInput = page.getByTestId("signout-confirm-phrase");

  // Delete is locked initially; the backup checkbox is immediately usable.
  await expect(deleteButton).toBeDisabled();
  await expect(backupCheckbox).toBeEnabled();
  await backupCheckbox.click();

  // Backup alone is not enough.
  await expect(deleteButton).toBeDisabled();

  // Wrong phrase keeps it locked.
  await phraseInput.fill("wipe my data");
  await expect(deleteButton).toBeDisabled();

  // Exact phrase (case/whitespace tolerant) unlocks it.
  await phraseInput.fill(`  ${CONFIRM_PHRASE.toUpperCase()}  `);
  await expect(deleteButton).toBeEnabled();

  // Clearing the phrase locks it again.
  await phraseInput.fill("");
  await expect(deleteButton).toBeDisabled();
});

test("completing both gates invokes sign_out", async ({ page }) => {
  await installMockBridge(page);
  await page.goto("/");
  await openSignOutDialog(page);

  await page.getByTestId("signout-backup-confirm").click();
  await page.getByTestId("signout-confirm-phrase").fill(CONFIRM_PHRASE);

  const deleteButton = page.getByTestId("signout-confirm");
  await expect(deleteButton).toBeEnabled();
  await deleteButton.click();

  await expect
    .poll(() =>
      page.evaluate(
        () =>
          (
            window as Window & { __BUZZ_E2E_COMMANDS__?: string[] }
          ).__BUZZ_E2E_COMMANDS__?.includes("sign_out") ?? false,
      ),
    )
    .toBe(true);
});

test("cancel resets the gates for the next open", async ({ page }) => {
  await installMockBridge(page);
  await page.goto("/");
  await openSignOutDialog(page);

  // Satisfy both gates, then cancel.
  await page.getByTestId("signout-backup-confirm").click();
  await page.getByTestId("signout-confirm-phrase").fill(CONFIRM_PHRASE);
  await page.getByRole("button", { name: "Cancel" }).click();
  await expect(page.getByRole("alertdialog")).not.toBeVisible();

  // Reopen — everything must be reset again.
  await page.getByTestId("signout-open-dialog").click();
  await expect(page.getByRole("alertdialog")).toBeVisible();
  await expect(page.getByTestId("signout-backup-confirm")).not.toBeChecked();
  await expect(page.getByTestId("signout-confirm-phrase")).toHaveValue("");
  await expect(page.getByTestId("signout-confirm")).toBeDisabled();
});

test("nsec load failure still allows sign-out (backup step degrades)", async ({
  page,
}) => {
  await installMockBridge(page, { nsecError: "Keychain locked" });
  await page.goto("/");
  await openSignOutDialog(page);

  // Error shown in place of the key; checkbox is still usable so the user is
  // not locked out of signing out.
  await expect(page.getByTestId("signout-nsec-error")).toContainText(
    "Keychain locked",
  );
  const backupCheckbox = page.getByTestId("signout-backup-confirm");
  await expect(backupCheckbox).toBeEnabled();

  await backupCheckbox.click();
  await page.getByTestId("signout-confirm-phrase").fill(CONFIRM_PHRASE);
  await expect(page.getByTestId("signout-confirm")).toBeEnabled();
});
