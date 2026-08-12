import { expect, type Page } from "@playwright/test";

export const WEB_APP_URL = "http://127.0.0.1:4173/app/";
export const WEB_RELAY_URL = "wss://buzz2.aviz.co.il";

export async function clearBrowserStorage(page: Page) {
  await page.goto(WEB_APP_URL, { waitUntil: "domcontentloaded" });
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

export function watchRelayAuth(page: Page) {
  const state = {
    authSent: false,
    authOk: false,
    wsOpened: false,
    frames: [] as string[],
  };

  const onFrame = (payload: string | Buffer) => {
    const text = typeof payload === "string" ? payload : payload.toString("utf8");
    if (!text) return;
    state.frames.push(text.slice(0, 200));
    if (text.includes("AUTH") || text.includes('"kind":22242')) {
      state.authSent = true;
    }
    if (
      text.startsWith('["OK"]') ||
      text.startsWith('["OK",') ||
      (text.includes('"OK"') && text.includes("true"))
    ) {
      state.authOk = true;
    }
  };

  page.on("websocket", (ws) => {
    if (!ws.url().startsWith("ws")) return;
    state.wsOpened = true;
    ws.on("framesent", (event) => onFrame(String(event.payload)));
    ws.on("framereceived", (event) => onFrame(String(event.payload)));
  });

  return state;
}

export async function completeMachineOnboarding(
  page: Page,
  backupPassword: string,
) {
  const machineGate = page.getByTestId("machine-onboarding-gate");
  await expect(machineGate).toBeVisible({ timeout: 120_000 });
  await page.getByRole("button", { name: "Create a new identity key" }).click();
  await expect(page.getByTestId("onboarding-page-backup")).toBeVisible({
    timeout: 30_000,
  });
  await page.getByTestId("backup-options-link").click();
  await page.getByTestId("backup-option-password").click();
  await page.getByTestId("backup-passphrase-input").fill(backupPassword);
  await page.getByTestId("encrypted-backup-create").click();
  await expect(
    page.getByRole("heading", { name: "Optionally, test your backup" }),
  ).toBeVisible({ timeout: 60_000 });
  await page.getByTestId("backup-return-to-onboarding").click();
  await page.getByTestId("onboarding-next").click();
  // Web auto-skips harness setup — never land on the desktop-only setup/config steps.
  await expectWebSkipsHarnessSetup(page);
}

export async function expectStarterTeamImagesLoaded(page: Page) {
  for (const name of ["fizz", "honey", "bumble"] as const) {
    const image = page.getByTestId(`starter-persona-${name}`);
    await expect(image).toBeVisible({ timeout: 30_000 });
    await expect
      .poll(
        async () =>
          image.evaluate(
            (element) =>
              element instanceof HTMLImageElement &&
              element.complete &&
              element.naturalWidth > 0,
          ),
        { timeout: 30_000, message: `starter persona image ${name} failed to load` },
      )
      .toBe(true);
  }
}

export async function expectWebSkipsHarnessSetup(page: Page) {
  await expect(page.getByTestId("onboarding-page-2")).toHaveCount(0, {
    timeout: 30_000,
  });
  await expect(page.getByTestId("onboarding-page-config")).toHaveCount(0);
}

export async function expectWebSkipsCommunityJoinChoice(page: Page) {
  await expect(page.getByTestId("community-choice-join")).toHaveCount(0, {
    timeout: 120_000,
  });
  await expect(
    page.getByRole("heading", { name: "Join or create a community" }),
  ).toHaveCount(0);
  await expect(page.getByTestId("community-onboarding-flow")).toBeVisible({
    timeout: 120_000,
  });
}

/** @deprecated Use expectWebSkipsCommunityJoinChoice — web auto-connects the default relay. */
export async function joinBuzz2Community(page: Page) {
  await expectWebSkipsCommunityJoinChoice(page);
}

export async function completeCommunityOnboarding(page: Page, displayName: string) {
  await expect(page.getByTestId("community-onboarding-flow")).toBeVisible({
    timeout: 120_000,
  });
  await page.getByTestId("community-profile-name-key").fill(displayName);
  await page.getByTestId("community-profile-next").click();
  await expect(
    page.getByRole("heading", { name: "Meet your starter team" }),
  ).toBeVisible({ timeout: 120_000 });
  await expectStarterTeamImagesLoaded(page);
  await page.getByTestId("community-team-intro-enter").click();
  await expect(page.getByTestId("community-onboarding-flow")).toHaveCount(0, {
    timeout: 180_000,
  });
}

export async function bootWebClient(
  page: Page,
  options: { backupPassword: string; displayName: string },
) {
  await clearBrowserStorage(page);
  await page.waitForLoadState("networkidle");
  await completeMachineOnboarding(page, options.backupPassword);
  await expectWebSkipsCommunityJoinChoice(page);
  await expect(page.getByTestId("machine-onboarding-gate")).toHaveCount(0, {
    timeout: 60_000,
  });
  await completeCommunityOnboarding(page, options.displayName);
}

export async function expectRelayAuth(page: Page, auth: ReturnType<typeof watchRelayAuth>) {
  if (!auth.wsOpened) {
    await page
      .waitForEvent("websocket", { timeout: 120_000 })
      .catch(() => undefined);
  }

  await expect
    .poll(
      () => auth.wsOpened && auth.authSent && auth.authOk,
      {
        message: `NIP-42 AUTH did not succeed. ws=${auth.wsOpened} sent=${auth.authSent} ok=${auth.authOk} frames=${auth.frames.slice(-8).join(" | ")}`,
        timeout: 120_000,
        intervals: [500, 1_000, 2_000, 3_000],
      },
    )
    .toBe(true);
  await expect(page.getByTestId("community-apply-error")).toHaveCount(0);
}

export async function waitForStableMessageId(
  page: Page,
  text: string,
): Promise<string> {
  let messageId = "";
  await expect
    .poll(
      async () => {
        const row = page.getByTestId("message-row").filter({ hasText: text }).last();
        messageId = (await row.getAttribute("data-message-id")) ?? "";
        return messageId.length > 0 && !messageId.startsWith("optimistic-");
      },
      {
        message: `Timed out waiting for relay-confirmed message id for "${text}"`,
        timeout: 120_000,
      },
    )
    .toBe(true);
  return messageId;
}
