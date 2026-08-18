/** HTML metadata extraction for link previews (mirrors desktop Tauri parser). */

const MAX_METADATA_CHARS = 180;
const MAX_METADATA_DESCRIPTION_CHARS = 280;

export type ParsedLinkPreviewHtml = {
  title: string;
  siteName: string | null;
  description: string | null;
};

function decodeHtmlEntities(value: string): string {
  let decoded = value
    .replaceAll("&amp;", "&")
    .replaceAll("&quot;", '"')
    .replaceAll("&#39;", "'")
    .replaceAll("&#x27;", "'")
    .replaceAll("&apos;", "'")
    .replaceAll("&lt;", "<")
    .replaceAll("&gt;", ">");

  while (true) {
    const start = decoded.indexOf("&#");
    if (start < 0) break;
    const end = decoded.indexOf(";", start);
    if (end < 0) break;
    const entity = decoded.slice(start + 2, end);
    const parsed = entity.startsWith("x") || entity.startsWith("X")
      ? Number.parseInt(entity.slice(1), 16)
      : Number.parseInt(entity, 10);
    if (!Number.isFinite(parsed)) break;
    decoded =
      decoded.slice(0, start) +
      String.fromCodePoint(parsed) +
      decoded.slice(end + 1);
  }
  return decoded;
}

function extractMetaContent(
  html: string,
  keyAttr: string,
  keyValue: string,
): string | null {
  const lower = html.toLowerCase();
  let searchFrom = 0;

  while (true) {
    const start = lower.indexOf("<meta", searchFrom);
    if (start < 0) return null;
    const relativeEnd = lower.indexOf(">", start);
    if (relativeEnd < 0) return null;
    const end = relativeEnd + 1;
    const tag = html.slice(start, end);
    if (
      attrValue(tag, keyAttr)?.localeCompare(keyValue, undefined, {
        sensitivity: "accent",
      }) === 0
    ) {
      const content = attrValue(tag, "content");
      if (content) return content;
    }
    searchFrom = end;
  }
}

function extractTitleTag(html: string): string | null {
  const lower = html.toLowerCase();
  const start = lower.indexOf("<title");
  if (start < 0) return null;
  const openEnd = lower.indexOf(">", start);
  if (openEnd < 0) return null;
  const contentStart = openEnd + 1;
  const closeStart = lower.indexOf("</title>", contentStart);
  if (closeStart < 0) return null;
  return decodeHtmlEntities(html.slice(contentStart, closeStart));
}

function attrValue(tag: string, attr: string): string | null {
  const lower = tag.toLowerCase();
  const needle = attr.toLowerCase();
  let searchFrom = 0;

  while (true) {
    const nameStart = lower.indexOf(needle, searchFrom);
    if (nameStart < 0) return null;
    const nameEnd = nameStart + needle.length;
    const before = lower[nameStart - 1];
    const after = lower[nameEnd];
    const boundaryBefore =
      !before || !/[a-z0-9_-]/i.test(before);
    const boundaryAfter = !after || !/[a-z0-9_-]/i.test(after);
    if (boundaryBefore && boundaryAfter) {
      const rest = tag.slice(nameEnd);
      const equalsOffset = rest.indexOf("=");
      if (equalsOffset < 0) return null;
      const value = rest.slice(equalsOffset + 1).trimStart();
      const quote = value[0];
      if (quote === '"' || quote === "'") {
        const valueBody = value.slice(1);
        const valueEnd = valueBody.indexOf(quote);
        if (valueEnd < 0) return null;
        return decodeHtmlEntities(valueBody.slice(0, valueEnd));
      }
      const valueEnd =
        value.search(/\s|>/) >= 0 ? value.search(/\s|>/) : value.length;
      return decodeHtmlEntities(value.slice(0, valueEnd));
    }
    searchFrom = nameEnd;
  }
}

function normalizeMetadataText(raw: string): string | null {
  let normalized = decodeHtmlEntities(raw)
    .split(/\s+/)
    .filter(Boolean)
    .join(" ");
  for (const suffix of [
    " - Google Docs",
    " - Google Sheets",
    " - Google Slides",
    " - Google Drive",
  ]) {
    if (normalized.endsWith(suffix)) {
      normalized = normalized.slice(0, -suffix.length).trim();
      break;
    }
  }
  if (
    normalized === "" ||
    normalized === "Sign in - Google Accounts" ||
    normalized === "Google Docs" ||
    normalized === "Google Sheets" ||
    normalized === "Google Slides"
  ) {
    return null;
  }
  return [...normalized].slice(0, MAX_METADATA_CHARS).join("");
}

function normalizeMetadataDescription(raw: string): string | null {
  const decoded = decodeHtmlEntities(raw)
    .replaceAll("\r\n", "\n")
    .replaceAll("\r", "\n");
  const normalized = decoded
    .split("\n")
    .map((line) => line.split(/\s+/).filter(Boolean).join(" "))
    .join("\n")
    .trim();
  if (!normalized) return null;
  return [...normalized].slice(0, MAX_METADATA_DESCRIPTION_CHARS).join("");
}

export function extractLinkPreviewMetadataFromHtml(
  html: string,
): ParsedLinkPreviewHtml | null {
  const title =
    extractMetaContent(html, "property", "og:title") ??
    extractMetaContent(html, "name", "twitter:title") ??
    extractTitleTag(html);
  const normalizedTitle = title ? normalizeMetadataText(title) : null;
  if (!normalizedTitle) return null;

  const siteNameRaw = extractMetaContent(html, "property", "og:site_name");
  const siteName = siteNameRaw ? normalizeMetadataText(siteNameRaw) : null;
  const descriptionRaw =
    extractMetaContent(html, "property", "og:description") ??
    extractMetaContent(html, "name", "twitter:description");
  const description = descriptionRaw
    ? normalizeMetadataDescription(descriptionRaw)
    : null;

  return {
    title: normalizedTitle,
    siteName,
    description,
  };
}

export function extractImageUrl(html: string, pageUrl: string): string | null {
  const lower = html.toLowerCase();
  let searchFrom = 0;
  while (true) {
    const start = lower.indexOf("<meta", searchFrom);
    if (start < 0) break;
    const relativeEnd = lower.indexOf(">", start);
    if (relativeEnd < 0) break;
    const end = relativeEnd + 1;
    const tag = html.slice(start, end);
    const property = attrValue(tag, "property") ?? attrValue(tag, "name");
    if (
      property?.localeCompare("og:image", undefined, {
        sensitivity: "accent",
      }) === 0 ||
      property?.localeCompare("twitter:image", undefined, {
        sensitivity: "accent",
      }) === 0
    ) {
      const content = attrValue(tag, "content");
      if (content) {
        try {
          return new URL(content, pageUrl).href;
        } catch {
          return null;
        }
      }
    }
    searchFrom = end;
  }
  return null;
}

export function extractFaviconUrl(html: string, pageUrl: string): string | null {
  const lower = html.toLowerCase();
  let searchFrom = 0;
  let fallback: string | null = null;

  while (true) {
    const start = lower.indexOf("<link", searchFrom);
    if (start < 0) break;
    const relativeEnd = lower.indexOf(">", start);
    if (relativeEnd < 0) break;
    const end = relativeEnd + 1;
    const tag = html.slice(start, end);
    const rel = attrValue(tag, "rel");
    const isIcon = rel
      ?.split(/\s+/)
      .some(
        (token) =>
          token.localeCompare("icon", undefined, { sensitivity: "accent" }) ===
            0 ||
          token.localeCompare("apple-touch-icon", undefined, {
            sensitivity: "accent",
          }) === 0,
      );
    if (isIcon) {
      const href = attrValue(tag, "href");
      if (href) {
        try {
          const resolved = new URL(href, pageUrl).href;
          if (rel?.toLowerCase().includes("apple-touch-icon")) {
            return resolved;
          }
          fallback ??= resolved;
        } catch {
          // ignore invalid favicon href
        }
      }
    }
    searchFrom = end;
  }
  return fallback;
}
