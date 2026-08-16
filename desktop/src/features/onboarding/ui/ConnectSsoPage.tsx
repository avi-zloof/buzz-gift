import * as React from "react";

import {
  generateBackupPassphrase,
  importIdentity,
} from "@/shared/api/tauriIdentity";
import { updateProfile } from "@/shared/api/tauriProfiles";
import { markCommunityOnboardingComplete } from "@/features/onboarding/communityOnboarding";
import {
  initFirstCommunity,
  loadCommunities,
} from "@/features/communities/communityStorage";
import {
  applyConnectCodeInput,
  clearSsoLoggedOut,
  CONNECT_SSO_CODE_LENGTH,
  CONNECT_SSO_CODE_TTL_MS,
  CONNECT_SSO_EMAIL_PLACEHOLDER,
  connectSsoAdvanceToCode,
  connectSsoApiUrl,
  connectSsoDocumentTitle,
  connectSsoSubmitLabel,
  defaultConnectSsoRelayWsUrl,
  formatConnectCodeExpiry,
  persistSsoDisplayName,
  persistSsoUnlockSecret,
  type ConnectSsoStage,
} from "@/features/onboarding/connectSso";
import { isWebClient } from "@/shared/platform/runtime";
import { useSystemColorScheme } from "@/shared/theme/useSystemColorScheme";
import { Button } from "@/shared/ui/button";
import { BuzzMark } from "@/shared/ui/buzz-logo/BuzzMark";
import { Input } from "@/shared/ui/input";

type ConnectVerifyResponse = {
  ok?: boolean;
  error?: string;
  reused?: boolean;
  display_name?: string;
  redirect?: string;
  nsec?: string;
  pubkey?: string;
};

function connectApiUrl(path: "/connect/email" | "/connect/verify"): string {
  return connectSsoApiUrl(path, {
    sameOrigin: isWebClient(),
    relayUrl: defaultConnectSsoRelayWsUrl(),
  });
}

async function readJson(response: Response): Promise<ConnectVerifyResponse> {
  try {
    return (await response.json()) as ConnectVerifyResponse;
  } catch {
    return {};
  }
}

async function persistSsoIdentity(
  nsec: string,
  pubkey: string,
  displayName?: string,
): Promise<void> {
  if (isWebClient()) {
    const passphrase = await generateBackupPassphrase();
    await importIdentity(nsec, passphrase);
    persistSsoUnlockSecret(passphrase);
  } else {
    await importIdentity(nsec);
  }
  if (displayName) {
    persistSsoDisplayName(displayName);
    try {
      await updateProfile({ displayName });
    } catch {
      // Directory name still comes from local SSO storage if the relay write lags.
    }
  }
  window.localStorage.setItem(`buzz-onboarding-complete.v1:${pubkey}`, "true");
  window.localStorage.setItem(
    `buzz-machine-onboarding-complete.v2:${pubkey}`,
    "true",
  );
  const relayUrl = defaultConnectSsoRelayWsUrl();
  markCommunityOnboardingComplete(pubkey, relayUrl);
  if (loadCommunities().length === 0) {
    initFirstCommunity(relayUrl, pubkey);
  }
}

type ConnectSsoPageProps = {
  /** Desktop remounts into the app. Web keeps `window.location.replace`. */
  onAuthenticated?: () => void;
};

export function ConnectSsoPage({ onAuthenticated }: ConnectSsoPageProps = {}) {
  const systemColorScheme = useSystemColorScheme();
  const [stage, setStage] = React.useState<ConnectSsoStage>("email");
  const [email, setEmail] = React.useState("");
  const [code, setCode] = React.useState("");
  const [error, setError] = React.useState("");
  const [submitting, setSubmitting] = React.useState(false);
  const [expiresAt, setExpiresAt] = React.useState<number | null>(null);
  const [now, setNow] = React.useState(() => Date.now());
  const codeRef = React.useRef<HTMLInputElement | null>(null);
  const sid = React.useMemo(
    () => new URLSearchParams(window.location.search).get("sid") ?? "",
    [],
  );

  React.useEffect(() => {
    document.title = connectSsoDocumentTitle("/connect");
  }, []);

  React.useEffect(() => {
    if (stage === "code") {
      codeRef.current?.focus();
    }
  }, [stage]);

  React.useEffect(() => {
    if (stage !== "code" || expiresAt === null) {
      return;
    }
    const timer = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, [expiresAt, stage]);

  const resetToEmail = React.useCallback(() => {
    setStage("email");
    setCode("");
    setError("");
    setExpiresAt(null);
  }, []);

  const sendCode = React.useCallback(async () => {
    setError("");
    setSubmitting(true);
    const trimmedEmail = email.trim();
    try {
      const response = await fetch(connectApiUrl("/connect/email"), {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email: trimmedEmail, sid }),
      });
      const data = await readJson(response);
      if (!response.ok || !data.ok) {
        throw new Error(data.error || "Could not send code");
      }
      setExpiresAt(Date.now() + CONNECT_SSO_CODE_TTL_MS);
      setStage(connectSsoAdvanceToCode());
    } catch (cause) {
      setError(
        cause instanceof Error ? cause.message : "Could not complete sign-in",
      );
    } finally {
      setSubmitting(false);
    }
  }, [email, sid]);

  const submit = React.useCallback(
    async (nextCode = code) => {
      if (stage === "email") {
        await sendCode();
        return;
      }
      setError("");
      setSubmitting(true);
      const trimmedEmail = email.trim();
      try {
        const response = await fetch(connectApiUrl("/connect/verify"), {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ email: trimmedEmail, code: nextCode, sid }),
        });
        const data = await readJson(response);
        if (!response.ok || !data.ok || !data.nsec || !data.pubkey) {
          throw new Error(data.error || "Wrong code");
        }
        await persistSsoIdentity(data.nsec, data.pubkey, data.display_name);
        clearSsoLoggedOut();
        if (onAuthenticated) {
          onAuthenticated();
          return;
        }
        window.location.replace(data.redirect || "/");
      } catch (cause) {
        setError(
          cause instanceof Error ? cause.message : "Could not complete sign-in",
        );
      } finally {
        setSubmitting(false);
      }
    },
    [code, email, onAuthenticated, sendCode, sid, stage],
  );

  const onEmailInput = React.useCallback((value: string) => {
    setEmail(value);
  }, []);

  const onCodeInput = React.useCallback(
    (value: string) => {
      const next = applyConnectCodeInput(value);
      setCode(next.code);
      if (next.autoSubmit && !submitting) {
        void submit(next.code);
      }
    },
    [submit, submitting],
  );

  const remainingMs = expiresAt === null ? null : expiresAt - now;

  return (
    <div
      className="buzz-onboarding-neutral-theme buzz-startup-shell flex min-h-dvh items-center justify-center bg-background px-4 py-8 text-foreground"
      data-system-color-scheme={systemColorScheme}
      data-testid="connect-sso-page"
    >
      <div className="w-full max-w-[26rem] rounded-2xl border border-border/60 bg-card/80 p-6 shadow-sm">
        <div className="mb-5 flex items-center gap-3 text-muted-foreground">
          <span className="block w-9 text-foreground">
            <BuzzMark className="h-auto w-full" />
          </span>
          <p className="text-2xs font-semibold uppercase tracking-[0.14em]">
            Buzz · Connect
          </p>
        </div>
        <h1 className="text-2xl font-semibold tracking-tight">
          Sign in to Buzz
        </h1>
        <p className="mt-2 text-sm leading-6 text-muted-foreground">
          Use your work email. We’ll send a 6-digit code. You land as yourself.
        </p>
        <form
          className="mt-6 pb-16 text-left"
          onSubmit={(event) => {
            event.preventDefault();
            void submit();
          }}
        >
          <label
            className="text-sm text-muted-foreground"
            htmlFor="connect-email"
          >
            Work email
          </label>
          <Input
            autoComplete="email"
            autoCorrect="off"
            className="mt-1.5 h-11 text-base"
            data-testid="connect-sso-email"
            disabled={stage === "code" || submitting}
            id="connect-email"
            name="email"
            onChange={(event) => onEmailInput(event.target.value)}
            onInput={(event) =>
              onEmailInput((event.target as HTMLInputElement).value)
            }
            placeholder={CONNECT_SSO_EMAIL_PLACEHOLDER}
            required
            spellCheck={false}
            type="email"
            value={email}
          />
          {stage === "code" ? (
            <div className="mt-4">
              <label
                className="text-sm text-muted-foreground"
                htmlFor="connect-code"
              >
                6-digit code
              </label>
              <Input
                autoComplete="one-time-code"
                className="mt-1.5 h-11 tracking-[0.35em] text-base"
                data-testid="connect-sso-code"
                disabled={submitting}
                id="connect-code"
                inputMode="numeric"
                maxLength={CONNECT_SSO_CODE_LENGTH}
                name="one-time-code"
                onChange={(event) => onCodeInput(event.target.value)}
                onInput={(event) =>
                  onCodeInput((event.target as HTMLInputElement).value)
                }
                pattern={`[0-9]{${CONNECT_SSO_CODE_LENGTH}}`}
                ref={codeRef}
                value={code}
              />
              {remainingMs !== null ? (
                <p
                  className="mt-2 text-sm text-muted-foreground"
                  data-testid="connect-sso-expiry"
                >
                  {formatConnectCodeExpiry(remainingMs)}
                </p>
              ) : null}
            </div>
          ) : null}
          <Button
            className="relative z-10 mt-8 h-11 w-full rounded-full"
            data-testid="connect-sso-submit"
            disabled={submitting}
            type="submit"
          >
            {connectSsoSubmitLabel(stage)}
          </Button>
          {stage === "code" ? (
            <div className="relative z-10 mt-3 flex flex-col gap-2">
              <Button
                data-testid="connect-sso-resend"
                disabled={submitting}
                onClick={() => {
                  setCode("");
                  void sendCode();
                }}
                type="button"
                variant="ghost"
              >
                Resend code
              </Button>
              <Button
                data-testid="connect-sso-different-email"
                disabled={submitting}
                onClick={resetToEmail}
                type="button"
                variant="ghost"
              >
                Use a different email
              </Button>
            </div>
          ) : null}
          <p
            className="mt-3 min-h-5 text-sm text-destructive"
            data-testid="connect-sso-error"
          >
            {error}
          </p>
        </form>
      </div>
    </div>
  );
}
