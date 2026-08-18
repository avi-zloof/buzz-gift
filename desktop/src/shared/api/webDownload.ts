import { getWebRelayHttpUrl } from "@/shared/platform/webRelayConfig";
import { isRelayDownloadable } from "@/shared/ui/markdown/mediaEntry";

function triggerBrowserDownload(blob: Blob, filename: string) {
  const objectUrl = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = objectUrl;
  anchor.download = filename;
  anchor.rel = "noopener";
  anchor.style.display = "none";
  document.body.append(anchor);
  anchor.click();
  anchor.remove();
  window.setTimeout(() => URL.revokeObjectURL(objectUrl), 0);
}

/**
 * Download relay-hosted media in the browser when Tauri `download_file` is
 * unavailable. Only same-relay `/media/` URLs are allowed.
 */
export async function webDownloadMediaFile(
  url: string,
  filename: string,
): Promise<void> {
  const relayOrigin = getWebRelayHttpUrl().replace(/\/+$/, "");
  if (!isRelayDownloadable(url, relayOrigin)) {
    throw new Error("Downloads are only available for relay-hosted media");
  }

  const response = await fetch(url, { credentials: "omit" });
  if (!response.ok) {
    throw new Error(`Download failed with ${response.status}`);
  }
  const blob = await response.blob();
  triggerBrowserDownload(blob, filename);
}

export async function webFetchRelayMediaBytes(url: string): Promise<Uint8Array> {
  const relayOrigin = getWebRelayHttpUrl().replace(/\/+$/, "");
  if (!isRelayDownloadable(url, relayOrigin)) {
    throw new Error("Media fetch is only available for relay-hosted URLs");
  }
  const response = await fetch(url, { credentials: "omit" });
  if (!response.ok) {
    throw new Error(`Failed to fetch media: ${response.status}`);
  }
  return new Uint8Array(await response.arrayBuffer());
}
