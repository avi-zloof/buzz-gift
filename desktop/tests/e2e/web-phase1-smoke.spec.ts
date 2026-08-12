import { expect, test } from "@playwright/test";
import fs from "node:fs";
import path from "node:path";

const APP_URL = "http://127.0.0.1:4173/app/";
const RELAY_URL = "wss://buzz2.aviz.co.il";
const BACKUP_PASSWORD = "phase1-smoke-pass";
const AGENT_REPLY_WAIT_MS = 90_000;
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

async function waitForAgentReply(
  page: import("@playwright/test").Page,
  prompt: string,
) {
  const deadline = Date.now() + AGENT_REPLY_WAIT_MS;
  while (Date.now() < deadline) {
    const rows = page.getByTestId("message-row");
    const count = await rows.count();
    for (let index = count - 1; index >= 0; index -= 1) {
      const row = rows.nth(index);
      const text = (await row.innerText().catch(() => "")) ?? "";
      if (!text.includes(prompt)) {
        const botAvatar = row.locator('[role="bot"]');
        const agentOwner = row.locator('[data-testid="message-agent-owner"]');
        if (
          (await botAvatar.count()) > 0 ||
          (await agentOwner.count()) > 0
        ) {
          return row;
        }
      }
    }
    await page.waitForTimeout(2_000);
  }
  return null;
}

test.describe("INT-1276 web Phase 1 smoke", () => {
  test("onboarding → channel → members → send message → @agent mention", async ({
    page,
  }) => {
    test.setTimeout(420_000);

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

    await page.getByTestId("channel-members-trigger").click();
    await expect(page.getByTestId("members-sidebar")).toBeVisible({
      timeout: 30_000,
    });
    await expect(
      page
        .getByTestId("members-sidebar-people")
        .locator('[data-testid^="sidebar-member-"]')
        .first(),
    ).toBeVisible({ timeout: 30_000 });
    await saveScreenshot(page, "02b-members-sidebar");
    await page.keyboard.press("Escape");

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
    const mentionLabel =
      (await suggestion.getAttribute("data-testid"))?.replace(
        "mention-suggestion-",
        "",
      ) ?? "agent";
    await suggestion.click();
    const agentPrompt = `web-phase1-agent-${Date.now()}`;
    await composer.press("End");
    await composer.type(` ${agentPrompt}`);
    await composer.press("Enter");
    await saveScreenshot(page, "04-agent-mention-sent");

    await expect(page.getByText(agentPrompt, { exact: false })).toBeVisible({
      timeout: 30_000,
    });
    await expect(
      page.locator("[data-mention].agent-mention-highlight").first(),
    ).toBeVisible({ timeout: 15_000 });

    const agentReplyRow = await waitForAgentReply(page, agentPrompt);
    if (agentReplyRow) {
      await saveScreenshot(page, "05-agent-reply");
      test.info().annotations.push({
        type: "notice",
        description: `Live agent reply received after @${mentionLabel} mention.`,
      });
    } else {
      test.info().annotations.push({
        type: "notice",
        description:
          "ENV_GAP: No live kind:10100 ACP reply within 90s on buzz2. Membership sidebar + @mention publish verified; relay-agent pickup still requires a desktop-managed harness for Welcome personas (Fizz/Honey/Bumble). Smoke against a channel with a known live relay agent for full E2E.",
      });
    }
  });
});
