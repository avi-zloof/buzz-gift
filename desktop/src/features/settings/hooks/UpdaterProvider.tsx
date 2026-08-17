import { createContext, useContext, type ReactNode } from "react";

import { CheckForUpdatesDialog } from "../CheckForUpdatesDialog";
import { UpdateAvailableDialog } from "../UpdateAvailableDialog";
import { useUpdater } from "./use-updater";

type UpdaterContextValue = ReturnType<typeof useUpdater>;

const UpdaterContext = createContext<UpdaterContextValue | null>(null);

export function UpdaterProvider({ children }: { children: ReactNode }) {
  const updater = useUpdater();
  return (
    <UpdaterContext value={updater}>
      {children}
      {updater.manualCheckOpen ? (
        <CheckForUpdatesDialog
          currentVersion={updater.currentVersion}
          detectedVersion={updater.detectedVersion}
          onDismiss={updater.dismissManualCheck}
          onInstall={() => {
            void updater.installAndRelaunch();
          }}
          status={updater.status}
        />
      ) : updater.launchPrompt ? (
        <UpdateAvailableDialog
          currentVersion={updater.launchPrompt.currentVersion}
          onDismiss={updater.dismissLaunchPrompt}
          onInstall={() => {
            void updater.installAndRelaunch();
          }}
          status={updater.status}
          version={updater.launchPrompt.version}
        />
      ) : null}
    </UpdaterContext>
  );
}

export function useUpdaterContext(): UpdaterContextValue {
  const ctx = useContext(UpdaterContext);
  if (!ctx) {
    throw new Error("useUpdaterContext must be used within an UpdaterProvider");
  }
  return ctx;
}
