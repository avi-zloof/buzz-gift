/** Public Eitan desktop updater manifest (not GitHub releases). */
export const EITAN_LATEST_JSON_URL =
  "https://updates.aviz.co.il/assets/desktop-updates/latest.json";

/** One-line install / upgrade for Athena, Atlas, and local Macs. */
export const EITAN_INSTALL_COMMAND =
  "curl -fsSL https://updates.aviz.co.il/assets/desktop-updates/install-eitan-buzz.sh | bash";

type SemverTriple = [major: number, minor: number, patch: number];

function parseSemver(version: string): SemverTriple | null {
  const match = version.trim().match(/^(\d+)\.(\d+)\.(\d+)/);
  if (!match) {
    return null;
  }
  return [Number(match[1]), Number(match[2]), Number(match[3])];
}

/** True when `latest` is a higher semver than `current` (prerelease suffix ignored). */
export function isNewerVersion(latest: string, current: string): boolean {
  const latestParts = parseSemver(latest);
  const currentParts = parseSemver(current);
  if (!latestParts || !currentParts) {
    return false;
  }
  if (latestParts[0] !== currentParts[0]) {
    return latestParts[0] > currentParts[0];
  }
  if (latestParts[1] !== currentParts[1]) {
    return latestParts[1] > currentParts[1];
  }
  return latestParts[2] > currentParts[2];
}

export function parseLatestJsonVersion(json: unknown): string | null {
  if (!json || typeof json !== "object" || !("version" in json)) {
    return null;
  }
  const version = (json as { version: unknown }).version;
  if (typeof version !== "string") {
    return null;
  }
  const trimmed = version.trim();
  return trimmed.length > 0 ? trimmed : null;
}

type E2eLatestJsonWindow = Window & {
  __BUZZ_E2E__?: { mock?: { latestJsonVersion?: string | null } };
};

/**
 * Read the published desktop version from `latest.json`.
 * E2E never hits the network — tests opt in with `mock.latestJsonVersion`.
 */
export async function fetchLatestPublishedVersion(): Promise<string | null> {
  if (import.meta.env.MODE === "e2e") {
    const mocked = (window as E2eLatestJsonWindow).__BUZZ_E2E__?.mock
      ?.latestJsonVersion;
    return typeof mocked === "string" && mocked.length > 0 ? mocked : null;
  }

  try {
    const response = await fetch(EITAN_LATEST_JSON_URL, {
      cache: "no-store",
      headers: { Accept: "application/json" },
    });
    if (!response.ok) {
      return null;
    }
    return parseLatestJsonVersion(await response.json());
  } catch {
    return null;
  }
}

export function shouldShowLaunchUpdatePrompt(args: {
  currentVersion: string | null;
  dismissed: boolean;
  isWeb: boolean;
  publishedVersion: string | null;
}): boolean {
  if (args.dismissed || args.isWeb) {
    return false;
  }
  if (!args.publishedVersion || !args.currentVersion) {
    return false;
  }
  return isNewerVersion(args.publishedVersion, args.currentVersion);
}
