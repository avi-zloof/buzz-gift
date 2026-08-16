import { isTauri } from "@tauri-apps/api/core";

import { invokeTauri } from "@/shared/api/tauri";
import type { Identity } from "@/shared/api/types";
import { isWebClient } from "@/shared/platform/runtime";
import { readSsoDisplayName } from "@/shared/platform/ssoSessionStorage";
import {
  createBrowserAuthEvent,
  createBrowserNcryptsecBackup,
  generateBrowserBackupPassphrase,
  getBrowserIdentity,
  getBrowserNsec,
  importBrowserIdentity,
  persistBrowserIdentity,
  persistBrowserIdentityEncrypted,
  saveBrowserNcryptsecCopy,
  signBrowserRelayEvent,
  signOutBrowserIdentity,
  unlockBrowserIdentity,
  verifyBrowserNcryptsecBackup,
} from "@/shared/platform/browserKeystore";

type RawIdentity = {
  pubkey: string;
  display_name: string;
  storage?: Identity["storage"];
  lost?: boolean;
  locked?: boolean;
  reset_failed?: boolean;
};

function fromRawIdentity(raw: RawIdentity): Identity {
  return {
    pubkey: raw.pubkey,
    displayName: readSsoDisplayName() ?? raw.display_name,
    storage: raw.storage,
    lost: raw.lost === true,
    locked: raw.locked === true,
    resetFailed: raw.reset_failed === true,
  };
}

function canInvokeNativeIdentity(): boolean {
  if (isWebClient()) {
    return false;
  }
  if (isTauri()) {
    return true;
  }
  return (
    typeof window !== "undefined" &&
    Boolean(
      (window as Window & { __TAURI_INTERNALS__?: unknown })
        .__TAURI_INTERNALS__,
    )
  );
}

export async function getIdentity(): Promise<Identity> {
  if (isWebClient()) {
    return getBrowserIdentity();
  }
  if (!canInvokeNativeIdentity()) {
    throw new Error("get_identity: no native identity backend in web mode");
  }
  return fromRawIdentity(await invokeTauri<RawIdentity>("get_identity"));
}

export async function getNsec(): Promise<string> {
  if (isWebClient()) {
    return getBrowserNsec();
  }
  if (!canInvokeNativeIdentity()) {
    throw new Error("get_nsec: no native identity backend in web mode");
  }
  return invokeTauri<string>("get_nsec");
}

export async function importIdentity(
  nsec: string,
  password?: string,
): Promise<Identity> {
  if (isWebClient()) {
    return importBrowserIdentity(nsec, password);
  }
  if (!canInvokeNativeIdentity()) {
    throw new Error("import_identity: no native identity backend in web mode");
  }
  return fromRawIdentity(
    await invokeTauri<RawIdentity>("import_identity", { nsec, password }),
  );
}

export async function persistCurrentIdentity(): Promise<Identity> {
  if (isWebClient()) {
    return persistBrowserIdentity();
  }
  if (!canInvokeNativeIdentity()) {
    throw new Error(
      "persist_current_identity: no native identity backend in web mode",
    );
  }
  return fromRawIdentity(
    await invokeTauri<RawIdentity>("persist_current_identity"),
  );
}

export async function unlockWebIdentity(password: string): Promise<Identity> {
  return unlockBrowserIdentity(password);
}

/**
 * Wipe all local Buzz state (keychain, App Support, WebKit, nest, OAuth cache,
 * CLI symlinks) and relaunch into first-run onboarding.
 */
export async function signOut(): Promise<void> {
  if (isWebClient()) {
    await signOutBrowserIdentity();
    return;
  }
  if (!canInvokeNativeIdentity()) {
    throw new Error("sign_out: no native identity backend in web mode");
  }
  await invokeTauri("sign_out");
}

export type GeneratePassphraseOptions = {
  words?: number;
  separator?: string;
};

export async function generateBackupPassphrase(
  options?: GeneratePassphraseOptions,
): Promise<string> {
  if (isWebClient()) {
    return generateBrowserBackupPassphrase(options?.words, options?.separator);
  }
  return invokeTauri<string>("generate_backup_passphrase", {
    words: options?.words,
    separator: options?.separator,
  });
}

export async function createNcryptsecBackup(password: string): Promise<string> {
  if (isWebClient()) {
    return createBrowserNcryptsecBackup(password);
  }
  return invokeTauri<string>("create_ncryptsec_backup", { password });
}

export async function saveNcryptsecCopy(
  ncryptsec: string,
): Promise<string | null> {
  if (isWebClient()) {
    return saveBrowserNcryptsecCopy(ncryptsec);
  }
  return (
    (await invokeTauri<string | null>("save_ncryptsec_copy", { ncryptsec })) ??
    null
  );
}

export type BackupVerification = {
  pubkey: string;
  npub: string;
  matchesCurrentIdentity: boolean;
};

export async function verifyNcryptsecBackup(
  ncryptsec: string,
  password: string,
): Promise<BackupVerification> {
  if (isWebClient()) {
    return verifyBrowserNcryptsecBackup(ncryptsec, password);
  }
  return invokeTauri<BackupVerification>("verify_ncryptsec_backup", {
    ncryptsec,
    password,
  });
}

export async function signWebRelayEvent(input: {
  kind: number;
  content: string;
  createdAt?: number;
  tags: string[][];
}) {
  if (!isWebClient()) {
    throw new Error("signWebRelayEvent called outside web mode");
  }
  return signBrowserRelayEvent(input);
}

export async function createWebAuthEvent(input: {
  challenge: string;
  relayUrl: string;
}) {
  if (!isWebClient()) {
    throw new Error("createWebAuthEvent called outside web mode");
  }
  return createBrowserAuthEvent(input);
}

export { persistBrowserIdentityEncrypted };
