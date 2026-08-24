import {
  webFetchRelayMediaResponse,
  type WebFetchRelayMediaDeps,
} from "@/shared/api/webBlossomGet";

export { webFetchRelayMediaBytes } from "@/shared/api/webBlossomGet";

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
 * unavailable. Only same-relay `/media/` URLs are allowed, and the GET is
 * authorized with a Blossom `t=get` token (`<a download>` cannot send that
 * header).
 */
export async function webDownloadMediaFile(
  url: string,
  filename: string,
  deps: WebFetchRelayMediaDeps = {},
): Promise<void> {
  const response = await webFetchRelayMediaResponse(url, deps);
  const blob = await response.blob();
  triggerBrowserDownload(blob, filename);
}
