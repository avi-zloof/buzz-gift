import type { AcpRuntimeCatalogEntry } from "@/shared/api/types";
import {
  fromRawAcpRuntimeCatalogEntry,
  invokeTauri,
  type RawAcpRuntimeCatalogEntry,
} from "@/shared/api/tauri";
import { isWebClient } from "@/shared/platform/runtime";
import { isTauri } from "@tauri-apps/api/core";

/**
 * Discover the ACP runtime catalog.
 *
 * `force` defaults to `false` — the cheap backend path that serves cached
 * availability + auth statuses with no process spawns. Pass `{ force: true }`
 * only from surfaces that need fresh auth/version state (Settings, onboarding,
 * post-mutation refresh); that path runs the expensive probe pipeline.
 */
export async function discoverAcpRuntimes(options?: {
  force?: boolean;
}): Promise<AcpRuntimeCatalogEntry[]> {
  if (isWebClient() || !isTauri()) {
    return [];
  }
  const raw = await invokeTauri<RawAcpRuntimeCatalogEntry[]>(
    "discover_acp_providers",
    { force: options?.force ?? false },
  );
  return raw.map(fromRawAcpRuntimeCatalogEntry);
}
