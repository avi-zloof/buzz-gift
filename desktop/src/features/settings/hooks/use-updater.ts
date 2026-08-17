import { getVersion } from "@tauri-apps/api/app";
import { listen } from "@tauri-apps/api/event";
import { check, type Update } from "@tauri-apps/plugin-updater";
import { relaunch } from "@tauri-apps/plugin-process";
import { useState, useRef, useCallback, useEffect } from "react";

import { isAutoUpdateSupported } from "@/shared/api/tauri";
import { isWebClient } from "@/shared/platform/runtime";

import {
  EITAN_INSTALL_COMMAND,
  fetchLatestPublishedVersion,
  shouldShowLaunchUpdatePrompt,
} from "../lib/eitanUpdates";
import { subscribeCheckForUpdatesMenu } from "./checkForUpdatesMenu";

export type UpdateStatus =
  | { state: "idle" }
  | { state: "checking" }
  | { state: "up-to-date" }
  | { state: "unavailable" }
  | { state: "available"; version: string }
  | { state: "downloading" }
  | { state: "installing" }
  | { state: "ready" }
  | { state: "error"; message: string }
  | {
      state: "manual-required";
      version: string;
      /** Terminal install command for this product (Eitan, not GitHub). */
      installCommand: string;
    };

export type LaunchUpdatePrompt = {
  currentVersion: string;
  version: string;
};

const BACKGROUND_UPDATE_CHECK_INTERVAL_MS = 6 * 60 * 60 * 1000;
const BACKGROUND_BLOCKED_STATES = new Set<UpdateStatus["state"]>([
  "checking",
  "available",
  "downloading",
  "installing",
  "ready",
  "manual-required",
]);

function toErrorMessage(err: unknown): string {
  return err instanceof Error ? err.message : String(err);
}

function isUpdaterUnavailable(message: string): boolean {
  return (
    message.includes("plugin updater not found") ||
    message.includes("not initialized")
  );
}

function canRunBackgroundCheck(status: UpdateStatus): boolean {
  return !BACKGROUND_BLOCKED_STATES.has(status.state);
}

function initialUpdateStatus(): UpdateStatus {
  return { state: "idle" };
}

export function useUpdater() {
  const [status, setStatusState] = useState<UpdateStatus>(initialUpdateStatus);
  const statusRef = useRef<UpdateStatus>(initialUpdateStatus());
  const updateRef = useRef<Update | null>(null);
  const checkInFlightRef = useRef(false);
  const downloadInFlightRef = useRef(false);
  const installInFlightRef = useRef(false);
  const manualResultRequestedRef = useRef(false);
  const [publishedVersion, setPublishedVersion] = useState<string | null>(null);
  const [currentVersion, setCurrentVersion] = useState<string | null>(null);
  const [detectedVersion, setDetectedVersion] = useState<string | null>(null);
  const [launchPromptDismissed, setLaunchPromptDismissed] = useState(false);
  const [manualCheckOpen, setManualCheckOpen] = useState(false);

  const setStatus = useCallback((nextStatus: UpdateStatus) => {
    statusRef.current = nextStatus;
    setStatusState(nextStatus);
  }, []);

  const closeUpdate = useCallback(async () => {
    if (downloadInFlightRef.current || installInFlightRef.current) {
      return;
    }
    const current = updateRef.current;
    if (current) {
      updateRef.current = null;
      await current.close();
    }
  }, []);

  const downloadUpdate = useCallback(async () => {
    if (downloadInFlightRef.current) {
      return;
    }

    downloadInFlightRef.current = true;
    try {
      const update = updateRef.current;
      if (!update) {
        return;
      }

      setStatus({ state: "downloading" });
      await update.download();
      setStatus({ state: "ready" });
    } catch (err) {
      setStatus({ state: "error", message: toErrorMessage(err) });
    } finally {
      downloadInFlightRef.current = false;
    }
  }, [setStatus]);

  const installAndRelaunch = useCallback(async () => {
    if (installInFlightRef.current) {
      return;
    }

    const update = updateRef.current;
    if (!update) {
      return;
    }

    installInFlightRef.current = true;
    try {
      setStatus({ state: "installing" });
      await update.install();
      updateRef.current = null;
      await relaunch();
    } catch (err) {
      setStatus({ state: "error", message: toErrorMessage(err) });
    } finally {
      installInFlightRef.current = false;
    }
  }, [setStatus]);

  const runUpdateCheck = useCallback(
    async ({ background }: { background: boolean }) => {
      if (checkInFlightRef.current) {
        if (!background) {
          manualResultRequestedRef.current = true;
          setStatus({ state: "checking" });
        }
        return;
      }

      if (background && !canRunBackgroundCheck(statusRef.current)) {
        return;
      }

      checkInFlightRef.current = true;
      manualResultRequestedRef.current = false;

      try {
        await closeUpdate();

        if (!background) {
          setStatus({ state: "checking" });
        }

        const update = await check({
          headers: { "Cache-Control": "no-cache" },
        });
        const shouldShowQuietResult =
          !background || manualResultRequestedRef.current;

        if (update) {
          // Check support BEFORE exposing any actionable state — on a Linux
          // .deb, the window between "available" and "manual-required" would
          // let a click reach an un-updatable install.
          const autoUpdateOk = await isAutoUpdateSupported();
          updateRef.current = update;
          setDetectedVersion(update.version);
          if (autoUpdateOk) {
            setStatus({ state: "available", version: update.version });
            void downloadUpdate();
          } else {
            // Non-AppImage: surface the Eitan install command instead of
            // GitHub. updateRef is intentionally NOT retained.
            updateRef.current = null;
            setStatus({
              state: "manual-required",
              version: update.version,
              installCommand: EITAN_INSTALL_COMMAND,
            });
          }
        } else if (shouldShowQuietResult) {
          setStatus({ state: "up-to-date" });
        }
      } catch (err) {
        const message = toErrorMessage(err);
        const shouldShowQuietResult =
          !background || manualResultRequestedRef.current;

        if (isUpdaterUnavailable(message)) {
          console.warn(`updater unavailable: ${message}`);
          if (shouldShowQuietResult) {
            setStatus({ state: "unavailable" });
          }
          return;
        }

        if (shouldShowQuietResult) {
          setStatus({ state: "error", message });
        }
      } finally {
        manualResultRequestedRef.current = false;
        checkInFlightRef.current = false;
      }
    },
    [closeUpdate, downloadUpdate, setStatus],
  );

  const checkForUpdate = useCallback(async () => {
    if (isWebClient()) {
      return;
    }
    setManualCheckOpen(true);
    try {
      setCurrentVersion(await getVersion());
    } catch (error) {
      console.warn("manual update check could not read app version", error);
    }
    await runUpdateCheck({ background: false });
  }, [runUpdateCheck]);

  const checkForUpdateInBackground = useCallback(async () => {
    await runUpdateCheck({ background: true });
  }, [runUpdateCheck]);

  const dismissLaunchPrompt = useCallback(() => {
    setLaunchPromptDismissed(true);
  }, []);

  const dismissManualCheck = useCallback(() => {
    setManualCheckOpen(false);
    setLaunchPromptDismissed(true);
  }, []);

  useEffect(() => {
    if (isWebClient()) {
      return;
    }

    let cancelled = false;

    void (async () => {
      try {
        const [running, published] = await Promise.all([
          getVersion(),
          fetchLatestPublishedVersion(),
        ]);
        if (cancelled) {
          return;
        }
        setCurrentVersion(running);
        setPublishedVersion(published);
      } catch (error) {
        console.warn("launch update check failed", error);
      }
    })();

    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    if (isWebClient()) {
      return;
    }

    void checkForUpdateInBackground();

    const intervalId = window.setInterval(() => {
      void checkForUpdateInBackground();
    }, BACKGROUND_UPDATE_CHECK_INTERVAL_MS);

    return () => {
      window.clearInterval(intervalId);
      closeUpdate();
    };
  }, [checkForUpdateInBackground, closeUpdate]);

  useEffect(() => {
    return subscribeCheckForUpdatesMenu({
      isWeb: isWebClient(),
      listen,
      checkForUpdate,
    });
  }, [checkForUpdate]);

  const launchPrompt: LaunchUpdatePrompt | null = shouldShowLaunchUpdatePrompt({
    currentVersion,
    dismissed: launchPromptDismissed,
    isWeb: isWebClient(),
    publishedVersion,
  })
    ? {
        currentVersion: currentVersion ?? "",
        version: publishedVersion ?? "",
      }
    : null;

  return {
    status,
    checkForUpdate,
    currentVersion,
    detectedVersion,
    dismissLaunchPrompt,
    dismissManualCheck,
    installAndRelaunch,
    launchPrompt,
    manualCheckOpen,
  };
}
