import * as React from "react";
import { useQueryClient } from "@tanstack/react-query";
import { isTauri } from "@tauri-apps/api/core";
import { importIdentity, unlockWebIdentity } from "@/shared/api/tauriIdentity";
import { useIdentityQuery } from "@/shared/api/hooks";
import { isWebClient } from "@/shared/platform/runtime";
import { requestDesktopSsoReauth } from "@/features/onboarding/connectSso";
import { useSystemColorScheme } from "@/shared/theme/useSystemColorScheme";
import { Button } from "@/shared/ui/button";
import { Input } from "@/shared/ui/input";
import { StartupWindowDragRegion } from "@/shared/ui/StartupWindowDragRegion";
import { NostrKeyImportForm } from "./NostrKeyImportForm";

export function KeyringLockedScreen() {
  const queryClient = useQueryClient();
  const identityQuery = useIdentityQuery();
  const systemColorScheme = useSystemColorScheme();
  const [showImport, setShowImport] = React.useState(false);
  const [password, setPassword] = React.useState("");
  const [unlockError, setUnlockError] = React.useState<string | null>(null);
  const [isUnlocking, setIsUnlocking] = React.useState(false);
  const isBrowserKeystore =
    isWebClient() && identityQuery.data?.storage === "browser-keystore";

  React.useEffect(() => {
    if (isWebClient()) {
      window.location.replace("/connect");
      return;
    }
    requestDesktopSsoReauth();
  }, []);

  const handleReimportClick = React.useCallback(() => {
    const confirmed = window.confirm(
      isBrowserKeystore
        ? "Importing a different nsec replaces the identity stored in this browser. Continue?"
        : "Importing a different nsec replaces the identity currently locked in the keyring for this install. The previous identity will no longer be accessible. Continue?",
    );
    if (confirmed) {
      setShowImport(true);
    }
  }, [isBrowserKeystore]);

  const handleImport = React.useCallback(
    async (nsec: string, importPassword?: string) => {
      const identity = await importIdentity(nsec, importPassword);
      queryClient.setQueryData(["identity"], identity);
    },
    [queryClient],
  );

  const handleUnlock = React.useCallback(async () => {
    setIsUnlocking(true);
    setUnlockError(null);
    try {
      const identity = await unlockWebIdentity(password);
      queryClient.setQueryData(["identity"], identity);
    } catch (cause) {
      setUnlockError(
        cause instanceof Error ? cause.message : "Failed to unlock identity",
      );
    } finally {
      setIsUnlocking(false);
    }
  }, [password, queryClient]);

  return (
    <div
      className="buzz-onboarding-neutral-theme buzz-startup-shell flex items-center justify-center bg-background px-4 py-8 text-foreground"
      data-system-color-scheme={systemColorScheme}
      data-testid="keyring-locked"
    >
      <StartupWindowDragRegion />
      <div className="relative flex w-full max-w-[500px] flex-col items-center text-center">
        <h1 className="text-3xl font-semibold tracking-tight">
          {isBrowserKeystore
            ? "Unlock your browser identity"
            : "Unlock your system keyring"}
        </h1>
        <p className="mt-3 text-sm leading-6 text-muted-foreground">
          {isBrowserKeystore
            ? "Your identity is encrypted in this browser. Enter the backup password you chose during setup to unlock it for this session."
            : "Your identity is safe in the OS keyring, but it's unreachable this session. Unlock your keyring or sign into your desktop session, then relaunch Buzz."}
        </p>

        {showImport ? (
          <NostrKeyImportForm
            backLabel="Cancel"
            onBack={() => setShowImport(false)}
            onImport={handleImport}
          />
        ) : isBrowserKeystore ? (
          <div className="mt-8 flex w-full max-w-[300px] flex-col gap-3">
            <Input
              autoComplete="current-password"
              data-testid="web-identity-unlock-password"
              onChange={(event) => setPassword(event.target.value)}
              placeholder="Backup password"
              type="password"
              value={password}
            />
            {unlockError ? (
              <p className="text-sm text-destructive">{unlockError}</p>
            ) : null}
            <Button
              className="h-10 w-full"
              data-testid="web-identity-unlock-submit"
              disabled={isUnlocking || password.trim().length === 0}
              onClick={() => {
                void handleUnlock();
              }}
              type="button"
            >
              Unlock identity
            </Button>
            <Button
              className="h-10 w-full"
              onClick={handleReimportClick}
              type="button"
              variant="secondary"
            >
              Re-import your key instead
            </Button>
          </div>
        ) : (
          <div className="mt-8 flex w-full max-w-[300px] flex-col gap-3">
            {isTauri() ? (
              <Button
                className="h-10 w-full"
                data-testid="relaunch-app"
                onClick={() => {
                  void import("@tauri-apps/plugin-process").then(
                    ({ relaunch }) => relaunch(),
                  );
                }}
                type="button"
              >
                Relaunch Buzz
              </Button>
            ) : null}
            <Button
              className="h-10 w-full"
              onClick={handleReimportClick}
              type="button"
              variant="secondary"
            >
              Re-import your key instead
            </Button>
          </div>
        )}
      </div>
    </div>
  );
}
