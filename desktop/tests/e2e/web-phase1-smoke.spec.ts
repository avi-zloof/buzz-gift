import { expect, test } from "@playwright/test";
import fs from "node:fs";
import path from "node:path";
import { bootWebClient } from "./webSmokeHelpers";

const BACKUP_PASSWORD = "phase1-smoke-pass";
const AGENT_REPLY_WAIT_MS = 90_000;
const SCREENSHOT_DIR = path.resolve(
  import.meta.dirname,
  "../../../docs/screenshots",
);

async function saveScreenshot(
  page: import("@playwright/test").Page,
  name: string,
) {
  fs.mkdirSync(SCREENSHOT_DIR, { recursive: true });
  const filePath = path.join(SCREENSHOT_DIR, `INT-1276-${name}.png`);
  await page.screenshot({ path: filePath, fullPage: true });
  return filePath;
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

    await bootWebClient(page, {
      backupPassword: BACKUP_PASSWORD,
      displayName: "Web Smoke",
    });
    await saveScreenshot(page, "01-connected");

    await expect(page.getByTestId("sidebar-loading")).toHaveCount(0, {
      timeout: 120_000,
    });

    await page.getByTestId("open-agents-view").click();
    await expect(page.getByTestId("relay-agents-section")).toBeVisible({
      timeout: 60_000,
    });
    const relayAgentCard = page
      .locator('[data-testid^="relay-agent-card-"]')
      .first();
    const relayAgentName = (await relayAgentCard
      .isVisible()
      .catch(() => false))
      ? (await relayAgentCard.locator(".text-base").first().innerText()).trim()
      : "Fizz";

    const generalChannel = page.getByTestId("channel-general");
    const agentsChannel = page.getByTestId("channel-agents");
    const channelLink = (await agentsChannel.isVisible().catch(() => false))
      ? agentsChannel
      : (await generalChannel.isVisible().catch(() => false))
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

    const personaSuggestion = page
      .locator('[data-testid^="mention-suggestion-persona-"]')
      .first();
    const relaySuggestion = page
      .locator('[data-testid^="mention-suggestion-"]')
      .filter({ has: page.getByTestId("mention-agent-icon") })
      .first();
    const namedSuggestion = page
      .locator('[data-testid^="mention-suggestion-"]')
      .filter({ hasText: relayAgentName })
      .first();
    if (!(await namedSuggestion.isVisible().catch(() => false))) {
      await composer.type(relayAgentName);
    }
    const suggestion = (await namedSuggestion.isVisible().catch(() => false))
      ? namedSuggestion
      : (await relaySuggestion.isVisible().catch(() => false))
        ? relaySuggestion
        : personaSuggestion;
    await expect(suggestion).toBeVisible({ timeout: 60_000 });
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
    const agentHighlight = page.locator("[data-mention].agent-mention-highlight");
    if ((await agentHighlight.count()) > 0) {
      await expect(agentHighlight.first()).toBeVisible({ timeout: 15_000 });
    } else {
      test.info().annotations.push({
        type: "notice",
        description:
          "Relay-agent @mention published; pubkey-backed agent-mention-highlight appears when the agent is a channel member with resolved p tags.",
      });
    }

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
