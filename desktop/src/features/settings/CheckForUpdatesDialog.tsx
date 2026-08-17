import { Button } from "@/shared/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/shared/ui/dialog";

import { EitanInstallCommand } from "./EitanInstallCommand";
import type { UpdateStatus } from "./hooks/use-updater";
import { resolveCheckForUpdatesDialog } from "./lib/resolveCheckForUpdatesDialog";

function latestVersionCopy(currentVersion: string | null): string {
  return currentVersion
    ? `You're on the latest version (v${currentVersion})`
    : "You're on the latest version.";
}

export function CheckForUpdatesDialog({
  currentVersion,
  detectedVersion,
  onDismiss,
  onInstall,
  status,
}: {
  currentVersion: string | null;
  detectedVersion: string | null;
  onDismiss: () => void;
  onInstall: () => void;
  status: UpdateStatus;
}) {
  const view = resolveCheckForUpdatesDialog({
    currentVersion,
    detectedVersion,
    isWeb: false,
    manualCheckOpen: true,
    status,
  });

  if (view.kind === "hidden") {
    return null;
  }

  const title =
    view.kind === "checking"
      ? "Checking for updates"
      : view.kind === "up-to-date"
        ? "You're up to date"
        : view.kind === "error"
          ? "Couldn't check for updates"
          : view.kind === "unavailable"
            ? "Updates unavailable"
            : "Update available";

  const description =
    view.kind === "checking"
      ? "Looking for a newer version…"
      : view.kind === "up-to-date"
        ? latestVersionCopy(view.currentVersion)
        : view.kind === "available"
          ? `You're on v${view.currentVersion ?? "unknown"}. Version ${view.version} is available.`
          : view.kind === "manual-required"
            ? `Version ${view.version} is available.`
            : view.kind === "error"
              ? view.message
              : "In-app updates aren't available on this build.";

  return (
    <Dialog
      onOpenChange={(open) => {
        if (!open) {
          onDismiss();
        }
      }}
      open
    >
      <DialogContent
        className="sm:max-w-lg"
        data-testid="check-for-updates-dialog"
      >
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
          <DialogDescription>{description}</DialogDescription>
        </DialogHeader>

        {view.kind === "available" && view.canInstall ? (
          <p className="text-sm text-muted-foreground">
            The update is downloaded. Restart Eitan-Buzz to apply it.
          </p>
        ) : null}
        {view.kind === "available" && view.isPreparing ? (
          <p className="text-sm text-muted-foreground">
            Preparing the update&hellip;
          </p>
        ) : null}
        {view.kind === "manual-required" ||
        view.kind === "unavailable" ||
        view.kind === "error" ? (
          <EitanInstallCommand
            description={
              view.kind === "error"
                ? "You can still install the latest version from Terminal:"
                : view.kind === "manual-required"
                  ? "In-app updates aren't supported on this install. Run the Eitan installer:"
                  : undefined
            }
          />
        ) : null}

        <DialogFooter>
          <Button onClick={onDismiss} type="button" variant="outline">
            {view.kind === "available" ? "Later" : "OK"}
          </Button>
          {view.kind === "available" && view.canInstall ? (
            <Button onClick={onInstall} type="button">
              Update Now
            </Button>
          ) : null}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
