import type { UpdateStatus } from "../hooks/use-updater";

export type CheckForUpdatesDialogView =
  | { kind: "hidden" }
  | { kind: "checking" }
  | { kind: "up-to-date"; currentVersion: string | null }
  | {
      kind: "available";
      canInstall: boolean;
      currentVersion: string | null;
      isPreparing: boolean;
      version: string;
    }
  | { kind: "manual-required"; version: string }
  | { kind: "unavailable" }
  | { kind: "error"; message: string };

function versionFromStatus(
  status: UpdateStatus,
  detectedVersion: string | null,
): string {
  if (status.state === "available" || status.state === "manual-required") {
    return status.version;
  }
  return detectedVersion ?? "";
}

/**
 * What the manual Check for Updates dialog should show.
 * Background / launch checks stay hidden — only an explicit menu or
 * Settings check opens this surface, including the up-to-date result.
 */
export function resolveCheckForUpdatesDialog(args: {
  currentVersion: string | null;
  detectedVersion: string | null;
  isWeb: boolean;
  manualCheckOpen: boolean;
  status: UpdateStatus;
}): CheckForUpdatesDialogView {
  if (args.isWeb || !args.manualCheckOpen) {
    return { kind: "hidden" };
  }

  switch (args.status.state) {
    case "idle":
    case "checking":
      return { kind: "checking" };
    case "up-to-date":
      return { kind: "up-to-date", currentVersion: args.currentVersion };
    case "available":
    case "downloading":
    case "installing":
    case "ready":
      return {
        kind: "available",
        canInstall: args.status.state === "ready",
        currentVersion: args.currentVersion,
        isPreparing: args.status.state !== "ready",
        version: versionFromStatus(args.status, args.detectedVersion),
      };
    case "manual-required":
      return { kind: "manual-required", version: args.status.version };
    case "unavailable":
      return { kind: "unavailable" };
    case "error":
      return { kind: "error", message: args.status.message };
  }
}
