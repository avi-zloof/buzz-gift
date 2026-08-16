import { expect, test } from "@playwright/test";

import { CONNECT_SSO_DISPLAY_NAME_KEY } from "../../src/shared/platform/ssoSessionStorage";
import { waitForAnimations } from "../helpers/animations";
import { installMockBridge } from "../helpers/bridge";
import { openSettings } from "../helpers/settings";

const SHOTS = "test-results/desktop-sso";
const SSO_NAME = "Ada Lovelace";

test.describe("INT-1301 desktop SSO", () => {
  test.use({ viewport: { width: 1280, height: 720 } });

  test("first-run is work-email SSO", async ({ page }) => {
    await installMockBridge(page, undefined, {
      showConnectSso: true,
      skipCommunitySeed: true,
      skipOnboardingSeed: true,
    });
    await page.goto("/", { waitUntil: "domcontentloaded" });
    const sso = page.getByTestId("connect-sso-page");
    await expect(sso).toBeVisible();
    await expect(page.getByTestId("connect-sso-email")).toBeVisible();
    await expect(
      page.getByRole("heading", { name: "Sign in to Buzz" }),
    ).toBeVisible();
    await expect(page.getByTestId("connect-sso-footer")).toHaveText(
      "v0.0.0-e2e · 203.0.113.10",
    );
    await waitForAnimations(page);
    await page.screenshot({ path: `${SHOTS}/01-first-run-sso.png` });
  });

  test("logged-in user sees the SSO display name", async ({ page }) => {
    await page.addInitScript(
      ({ key, name }) => {
        window.localStorage.setItem(key, name);
      },
      { key: CONNECT_SSO_DISPLAY_NAME_KEY, name: SSO_NAME },
    );
    await installMockBridge(page);
    await page.goto("/", { waitUntil: "domcontentloaded" });
    const profile = page.getByTestId("sidebar-profile-card");
    await expect(profile).toBeVisible();
    await expect(profile.getByText(SSO_NAME)).toBeVisible();
    await waitForAnimations(page);
    await profile.screenshot({ path: `${SHOTS}/02-logged-in-name.png` });
  });

  test("log out returns to SSO, not wipe-all", async ({ page }) => {
    await installMockBridge(page);
    await page.goto("/", { waitUntil: "domcontentloaded" });
    await openSettings(page, "profile");
    const section = page.getByTestId("settings-signout");
    await section.scrollIntoViewIfNeeded();
    await expect(section.getByTestId("web-logout")).toBeVisible();
    await expect(section.getByTestId("signout-open-dialog")).toHaveCount(0);
    await waitForAnimations(page);
    await section.screenshot({ path: `${SHOTS}/03-logout-primary.png` });

    await section.getByTestId("web-logout").click();
    await expect(page.getByTestId("connect-sso-page")).toBeVisible();
    await expect(page.getByTestId("connect-sso-footer")).toHaveText(
      "v0.0.0-e2e · 203.0.113.10",
    );
    await waitForAnimations(page);
    await page.screenshot({ path: `${SHOTS}/04-logout-back-to-sso.png` });
  });
});
