import { webRelayJsonRequest } from "@/shared/api/webRelayHttp";
import {
  extractFaviconUrl,
  extractImageUrl,
  extractLinkPreviewMetadataFromHtml,
} from "@/shared/lib/linkPreviewHtml";
import type { LinkPreviewMetadata } from "@/shared/lib/useResolvedLinkPreviews";

const PREVIEW_FETCH_TIMEOUT_MS = 10_000;
const PREVIEW_HTML_MAX_BYTES = 256 * 1024;
const PREVIEW_IMAGE_MAX_BYTES = 2 * 1024 * 1024;

type RelayLinkPreviewResponse = {
  html?: string | null;
  error?: string | null;
};

function isBlockedPreviewHost(hostname: string): boolean {
  const host = hostname.toLowerCase();
  if (
    host === "localhost" ||
    host.endsWith(".localhost") ||
    host.endsWith(".local")
  ) {
    return true;
  }
  if (host === "0.0.0.0" || host === "[::]" || host === "::1") {
    return true;
  }
  if (/^127\./.test(host) || /^10\./.test(host) || /^192\.168\./.test(host)) {
    return true;
  }
  if (/^172\.(1[6-9]|2\d|3[0-1])\./.test(host)) {
    return true;
  }
  if (
    /^169\.254\./.test(host) ||
    /^100\.(6[4-9]|[7-9]\d|1[01]\d|12[0-7])\./.test(host)
  ) {
    return true;
  }
  return false;
}

function validatePreviewHref(href: string): URL {
  const url = new URL(href.trim());
  if (url.protocol !== "https:" || url.username || url.password) {
    throw new Error("link previews require an HTTPS URL without credentials");
  }
  if (url.port && url.port !== "443") {
    throw new Error("link previews require the default HTTPS port");
  }
  const host = url.hostname;
  if (!host || isBlockedPreviewHost(host)) {
    throw new Error("link preview host is not allowed");
  }
  return url;
}

async function fetchWithTimeout(
  input: RequestInfo | URL,
  init: RequestInit,
  timeoutMs: number,
): Promise<Response> {
  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(input, { ...init, signal: controller.signal });
  } finally {
    clearTimeout(timeoutId);
  }
}

async function readLimitedText(
  response: Response,
  limit: number,
): Promise<string> {
  const reader = response.body?.getReader();
  if (!reader) {
    const text = await response.text();
    return text.slice(0, limit);
  }
  const chunks: Uint8Array[] = [];
  let total = 0;
  while (total < limit) {
    const { done, value } = await reader.read();
    if (done || !value) break;
    const slice =
      value.byteLength > limit - total ? value.slice(0, limit - total) : value;
    chunks.push(slice);
    total += slice.byteLength;
  }
  const merged = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    merged.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return new TextDecoder().decode(merged);
}

function isHtmlResponse(response: Response): boolean {
  const contentType = response.headers.get("content-type") ?? "";
  const mime = contentType.split(";")[0]?.trim().toLowerCase() ?? "";
  return mime === "text/html" || mime === "application/xhtml+xml";
}

async function fetchPreviewHtmlViaRelay(href: string): Promise<string | null> {
  try {
    const response = await webRelayJsonRequest<RelayLinkPreviewResponse>(
      "/link-preview",
      {
        method: "POST",
        body: JSON.stringify({ href }),
      },
    );
    return response.html ?? null;
  } catch {
    return null;
  }
}

async function fetchPreviewHtmlDirect(href: string): Promise<string | null> {
  const response = await fetchWithTimeout(
    href,
    {
      method: "GET",
      headers: {
        Accept: "text/html,application/xhtml+xml;q=0.9",
      },
      redirect: "follow",
      credentials: "omit",
      mode: "cors",
    },
    PREVIEW_FETCH_TIMEOUT_MS,
  );
  if (!response.ok || !isHtmlResponse(response)) {
    return null;
  }
  return readLimitedText(response, PREVIEW_HTML_MAX_BYTES);
}

async function fetchPreviewAssetViaRelay(
  url: string,
): Promise<Uint8Array | null> {
  try {
    const response = await webRelayJsonRequest<{ bytes?: string | null }>(
      "/link-preview/asset",
      {
        method: "POST",
        body: JSON.stringify({ href: url }),
      },
    );
    if (!response.bytes) return null;
    const binary = atob(response.bytes);
    const bytes = new Uint8Array(binary.length);
    for (let index = 0; index < binary.length; index += 1) {
      bytes[index] = binary.charCodeAt(index);
    }
    return bytes;
  } catch {
    return null;
  }
}

async function fetchPreviewAssetDirect(
  url: string,
): Promise<Uint8Array | null> {
  const response = await fetchWithTimeout(
    url,
    {
      method: "GET",
      credentials: "omit",
      mode: "cors",
    },
    PREVIEW_FETCH_TIMEOUT_MS,
  );
  if (!response.ok) return null;
  const buffer = await response.arrayBuffer();
  if (buffer.byteLength > PREVIEW_IMAGE_MAX_BYTES) return null;
  return new Uint8Array(buffer);
}

function bytesToDataUrl(bytes: Uint8Array, mime: string): string {
  let binary = "";
  for (const byte of bytes) {
    binary += String.fromCharCode(byte);
  }
  return `data:${mime};base64,${btoa(binary)}`;
}

function detectImageMime(bytes: Uint8Array): string | null {
  if (
    bytes.length >= 8 &&
    bytes[0] === 0x89 &&
    bytes[1] === 0x50 &&
    bytes[2] === 0x4e &&
    bytes[3] === 0x47
  ) {
    return "image/png";
  }
  if (
    bytes.length >= 3 &&
    bytes[0] === 0xff &&
    bytes[1] === 0xd8 &&
    bytes[2] === 0xff
  ) {
    return "image/jpeg";
  }
  if (
    bytes.length >= 12 &&
    bytes[0] === 0x52 &&
    bytes[1] === 0x49 &&
    bytes[2] === 0x46 &&
    bytes[3] === 0x46 &&
    bytes[8] === 0x57 &&
    bytes[9] === 0x45 &&
    bytes[10] === 0x42 &&
    bytes[11] === 0x50
  ) {
    return "image/webp";
  }
  if (
    bytes.length >= 6 &&
    bytes[0] === 0x47 &&
    bytes[1] === 0x49 &&
    bytes[2] === 0x46 &&
    bytes[3] === 0x38
  ) {
    return "image/gif";
  }
  return null;
}

async function fetchSanitizedImageDataUrl(
  url: string,
): Promise<{ dataUrl: string; domain: string } | null> {
  const parsed = new URL(url);
  const bytes =
    (await fetchPreviewAssetViaRelay(url)) ??
    (await fetchPreviewAssetDirect(url));
  if (!bytes) return null;
  const mime = detectImageMime(bytes);
  if (!mime || mime === "image/gif") return null;
  return {
    dataUrl: bytesToDataUrl(bytes, mime),
    domain: parsed.hostname,
  };
}

/** HTML title / og:title only — no image fetch (channel website tabs). */
export async function webFetchLinkPreviewTitle(
  href: string,
): Promise<string | null> {
  try {
    validatePreviewHref(href);
  } catch {
    return null;
  }
  const html =
    (await fetchPreviewHtmlViaRelay(href)) ??
    (await fetchPreviewHtmlDirect(href));
  if (!html) return null;
  return extractLinkPreviewMetadataFromHtml(html)?.title ?? null;
}

export async function webFetchLinkPreviewMetadata(
  href: string,
): Promise<LinkPreviewMetadata | null> {
  try {
    validatePreviewHref(href);
  } catch {
    return null;
  }

  const html =
    (await fetchPreviewHtmlViaRelay(href)) ??
    (await fetchPreviewHtmlDirect(href));
  if (!html) return null;

  const parsed = extractLinkPreviewMetadataFromHtml(html);
  if (!parsed) return null;

  const metadata: LinkPreviewMetadata = {
    title: parsed.title,
    siteName: parsed.siteName,
    description: parsed.description,
    imageDataUrl: null,
    imageDomain: null,
    imageFetchState: "none",
    imageRetryAfterMs: null,
    faviconDataUrl: null,
  };

  const imageUrl = extractImageUrl(html, href);
  if (imageUrl) {
    const image = await fetchSanitizedImageDataUrl(imageUrl);
    if (image) {
      metadata.imageDataUrl = image.dataUrl;
      metadata.imageDomain = image.domain;
      metadata.imageFetchState = "image";
    } else {
      metadata.imageFetchState = "rejected";
    }
  }

  const faviconUrl = extractFaviconUrl(html, href);
  if (faviconUrl) {
    const favicon = await fetchSanitizedImageDataUrl(faviconUrl);
    if (favicon) {
      metadata.faviconDataUrl = favicon.dataUrl;
    }
  }

  return metadata;
}
