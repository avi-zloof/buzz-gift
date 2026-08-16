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

export function UpdateAvailableDialog({
  currentVersion,
  onDismiss,
  onInstall,
  status,
  version,
}: {
  currentVersion: string;
  onDismiss: () => void;
  onInstall: () => void;
  status: UpdateStatus;
  version: string;
}) {
  const canInstallNow = status.state === "ready";
  const isPreparing =
    status.state === "available" ||
    status.state === "downloading" ||
    status.state === "installing";

  return (
    <Dialog
      onOpenChange={(open) => {
        if (!open) {
          onDismiss();
        }
      }}
      open
    >
      <DialogContent className="sm:max-w-lg" data-testid="launch-update-prompt">
        <DialogHeader>
          <DialogTitle>Update available</DialogTitle>
          <DialogDescription>
            You&apos;re on v{currentVersion}. Version {version} is available.
          </DialogDescription>
        </DialogHeader>

        {canInstallNow ? (
          <p className="text-sm text-muted-foreground">
            The update is downloaded. Restart Eitan-Buzz to apply it.
          </p>
        ) : isPreparing ? (
          <p className="text-sm text-muted-foreground">
            Preparing the update&hellip;
          </p>
        ) : (
          <EitanInstallCommand />
        )}

        <DialogFooter>
          <Button onClick={onDismiss} type="button" variant="outline">
            Later
          </Button>
          {canInstallNow ? (
            <Button onClick={onInstall} type="button">
              Update Now
            </Button>
          ) : null}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
