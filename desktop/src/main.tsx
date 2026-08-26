import React from "react";
import ReactDOM from "react-dom/client";
import { App } from "@/app/App";
import { RootErrorBoundary } from "@/app/RootErrorBoundary";
import { NostrBindConsentDialog } from "@/features/profile/ui/NostrBindConsentDialog";
import "@fontsource-variable/inter/opsz.css";
import "@fontsource-variable/inter/opsz-italic.css";
import "@fontsource/jetbrains-mono/400.css";
import "@fontsource/jetbrains-mono/700.css";
import "@/shared/styles/globals.css";
import { UpdaterProvider } from "@/features/settings/hooks/UpdaterProvider";
import { migrateLegacyCommunityStorageBeforeRender } from "@/features/communities/legacyCommunityStorage";
import { CommunitiesProvider } from "@/features/communities/useCommunities";
import { huddleWindowChannelId } from "@/features/huddle/lib/huddleWindow";
import { CommunityOnboardingProvider } from "@/features/onboarding/communityOnboarding";
import { ThemeProvider } from "@/shared/theme/ThemeProvider";
import { EmojiBurstProvider } from "@/shared/ui/EmojiBurstProvider";
import { PoofBurstProvider } from "@/shared/ui/PoofBurstProvider";
import { Toaster } from "@/shared/ui/sonner";
import { TooltipProvider } from "@/shared/ui/tooltip";
import { recoverLocalStorageQuotaOnStartup } from "@/shared/lib/localStorageQuota";
import { startLocalStorageSweep } from "@/shared/lib/localStorageSweep";
import { initializeConversationDensityPreference } from "@/shared/lib/conversationDensityPreference";
import { initializeFontSizePreference } from "@/shared/lib/fontSizePreference";
import { getIdentity } from "@/shared/api/tauriIdentity";
import {
  BUZZ_SSO_LOGOUT_EVENT,
  BUZZ_SSO_REAUTH_EVENT,
  clearSsoLoggedOut,
  connectSsoDocumentTitle,
  isConnectSsoPath,
  isSsoCompleted,
  isSsoLoggedOut,
  readSsoUnlockSecret,
  shouldShowDesktopConnectSso,
} from "@/features/onboarding/connectSso";
import { ConnectSsoPage } from "@/features/onboarding/ui/ConnectSsoPage";
import { isWebClient } from "@/shared/platform/runtime";

type E2eWindow = Window & {
  __BUZZ_E2E__?: unknown;
};

const E2E_DEFAULT_PUBKEY = "deadbeef".repeat(8);
const E2E_COMMUNITY_ID = "e2e-default-community";
const ONBOARDING_COMPLETION_STORAGE_KEY_PREFIX = "buzz-onboarding-complete.v1:";
const DEV_STATE_RESET_PARAM = "resetDevState";

function resetDevWebviewStateFromUrl() {
  if (!import.meta.env.DEV) {
    return;
  }

  const url = new URL(window.location.href);
  if (url.searchParams.get(DEV_STATE_RESET_PARAM) !== "1") {
    return;
  }

  // WebKit groups every Buzz binary under one disk directory, but storage is
  // isolated by origin. Clearing here resets only this dev server's origin;
  // deleting the shared WebKit directory would also destroy installed-app state.
  window.localStorage.clear();
  window.sessionStorage.clear();
  url.searchParams.delete(DEV_STATE_RESET_PARAM);
  window.history.replaceState(window.history.state, "", url);
}

function configureDevE2eBridgeFromUrl() {
  if (!import.meta.env.DEV) {
    return;
  }

  const url = new URL(window.location.href);
  if (url.searchParams.get("e2e") !== "mock") {
    return;
  }

  const e2eWindow = window as E2eWindow;
  e2eWindow.__BUZZ_E2E__ ??= { mode: "mock" };

  const community = {
    addedAt: new Date().toISOString(),
    id: E2E_COMMUNITY_ID,
    name: "E2E Test",
    relayUrl: "ws://localhost:3000",
  };
  window.localStorage.setItem("buzz-communities", JSON.stringify([community]));
  window.localStorage.setItem("buzz-active-community-id", E2E_COMMUNITY_ID);
  window.localStorage.setItem(
    `${ONBOARDING_COMPLETION_STORAGE_KEY_PREFIX}${E2E_DEFAULT_PUBKEY}`,
    "true",
  );
}

function renderConnectSso() {
  ReactDOM.createRoot(document.getElementById("root") as HTMLElement).render(
    <React.StrictMode>
      <RootErrorBoundary>
        <ThemeProvider defaultTheme="buzz">
          <ConnectSsoPage />
        </ThemeProvider>
      </RootErrorBoundary>
    </React.StrictMode>,
  );
}

function DesktopSessionRoot({
  initialScreen,
}: {
  initialScreen: "sso" | "app";
}) {
  const [screen, setScreen] = React.useState<"sso" | "app">(initialScreen);

  React.useEffect(() => {
    const onLogout = () => setScreen("sso");
    const onReauth = () => setScreen("sso");
    window.addEventListener(BUZZ_SSO_LOGOUT_EVENT, onLogout);
    window.addEventListener(BUZZ_SSO_REAUTH_EVENT, onReauth);
    return () => {
      window.removeEventListener(BUZZ_SSO_LOGOUT_EVENT, onLogout);
      window.removeEventListener(BUZZ_SSO_REAUTH_EVENT, onReauth);
    };
  }, []);

  if (screen === "sso") {
    return (
      <ThemeProvider defaultTheme="buzz">
        <ConnectSsoPage
          onAuthenticated={() => {
            clearSsoLoggedOut();
            setScreen("app");
          }}
        />
      </ThemeProvider>
    );
  }

  return (
    <CommunitiesProvider>
      <CommunityOnboardingProvider enabled={huddleWindowChannelId() === null}>
        <ThemeProvider defaultTheme="buzz">
          <TooltipProvider delayDuration={300}>
            <EmojiBurstProvider>
              <PoofBurstProvider>
                <UpdaterProvider>
                  <App />
                  <NostrBindConsentDialog />
                </UpdaterProvider>
                <Toaster />
              </PoofBurstProvider>
            </EmojiBurstProvider>
          </TooltipProvider>
        </ThemeProvider>
      </CommunityOnboardingProvider>
    </CommunitiesProvider>
  );
}

function renderApp(initialScreen: "sso" | "app" = "app") {
  ReactDOM.createRoot(document.getElementById("root") as HTMLElement).render(
    <React.StrictMode>
      {/* block/buzz#5078 — catch any uncaught render error so a WebKit
          SecurityError from localStorage can't blank the whole window. */}
      <RootErrorBoundary>
        {isWebClient() ? (
          <CommunitiesProvider>
            <CommunityOnboardingProvider
              enabled={huddleWindowChannelId() === null}
            >
              <ThemeProvider defaultTheme="buzz">
                <TooltipProvider delayDuration={300}>
                  <EmojiBurstProvider>
                    <PoofBurstProvider>
                      <UpdaterProvider>
                        <App />
                        <NostrBindConsentDialog />
                      </UpdaterProvider>
                      <Toaster />
                    </PoofBurstProvider>
                  </EmojiBurstProvider>
                </TooltipProvider>
              </ThemeProvider>
            </CommunityOnboardingProvider>
          </CommunitiesProvider>
        ) : (
          <DesktopSessionRoot initialScreen={initialScreen} />
        )}
      </RootErrorBoundary>
    </React.StrictMode>,
  );
}

async function installE2eBridgeIfConfigured() {
  // The mock bridge is compiled only into dev and explicit E2E builds. A
  // pre-bootstrap global alone must never activate mock IPC in production.
  if (
    !(import.meta.env.DEV || import.meta.env.MODE === "e2e") ||
    !(window as E2eWindow).__BUZZ_E2E__
  ) {
    return;
  }

  const { maybeInstallE2eTauriMocks } = await import("@/testing/e2eBridge");
  maybeInstallE2eTauriMocks();
}

async function resolveDesktopConnectSsoScreen(): Promise<"sso" | "app"> {
  const e2eWindow = window as E2eWindow & {
    __BUZZ_E2E__?: { showConnectSso?: boolean };
  };
  const e2e = e2eWindow.__BUZZ_E2E__;
  // Only buzz-sso-completed.v1. A leftover display name or unlock secret
  // is not a login — those can survive in WebKit after Application Support
  // is new or cleared, and would skip Connect under a minted identity.key.
  const hasSsoSession = isSsoCompleted();
  const session = {
    isWebClient: isWebClient(),
    isE2e: Boolean(e2e),
    e2eForceSso: e2e?.showConnectSso === true,
    loggedOut: isSsoLoggedOut(),
    hasSsoSession,
  };
  try {
    const identity = await getIdentity();
    return shouldShowDesktopConnectSso({
      ...session,
      identityStorage: identity.storage,
      identityLost: identity.lost === true,
      identityLocked: identity.locked === true,
      identityResetFailed: identity.resetFailed === true,
    })
      ? "sso"
      : "app";
  } catch {
    return shouldShowDesktopConnectSso(session) ? "sso" : "app";
  }
}

async function bootstrap() {
  resetDevWebviewStateFromUrl();
  configureDevE2eBridgeFromUrl();
  recoverLocalStorageQuotaOnStartup();
  initializeConversationDensityPreference();
  initializeFontSizePreference();
  startLocalStorageSweep();
  if (import.meta.env.MODE === "web") {
    const { initBrowserKeystore, hasStoredBrowserIdentity } = await import(
      "@/shared/platform/browserKeystore"
    );
    const { unlockWebIdentity } = await import("@/shared/api/tauriIdentity");
    await initBrowserKeystore({ createEphemeral: false });
    const unlockSecret = readSsoUnlockSecret();
    if (unlockSecret) {
      try {
        await unlockWebIdentity(unlockSecret);
      } catch {
        // Stay on /connect rather than the leftover unlock-password screen.
      }
    }
    document.title = connectSsoDocumentTitle(window.location.pathname);
    if (isConnectSsoPath(window.location.pathname)) {
      renderConnectSso();
      return;
    }
    const stored = await hasStoredBrowserIdentity();
    if (!stored && !(window as E2eWindow).__BUZZ_E2E__) {
      window.location.replace("/connect");
      return;
    }
  }
  await installE2eBridgeIfConfigured();
  await migrateLegacyCommunityStorageBeforeRender();
  if (isWebClient()) {
    renderApp("app");
    return;
  }
  renderApp(await resolveDesktopConnectSsoScreen());
}

void bootstrap();
