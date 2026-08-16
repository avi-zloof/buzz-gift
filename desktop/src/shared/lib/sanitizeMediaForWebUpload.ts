/**
 * Prepare media for the browser PUT /upload path.
 *
 * Desktop Tauri re-encodes images in Rust before upload. The web client used
 * to send the raw file, so phone JPEGs with EXIF/ICC failed the relay's
 * MetadataForbidden check. Images are stripped (or canvas-re-encoded) here.
 * Videos and PDFs are not rewritten — if the relay would reject them, we
 * fail with a human-readable reason instead of pretending they were cleaned.
 */

import {
  isAnimatedPng,
  isAnimatedWebp,
  stripGifMetadata,
  stripJpegMetadata,
  stripPngMetadata,
  stripWebpMetadata,
} from "./stripImageMetadata";

export const METADATA_FORBIDDEN_USER_MESSAGE =
  "This image has extra metadata; try another photo or we should have stripped it — if you still see this, the strip failed.";

export const VIDEO_METADATA_USER_MESSAGE =
  "This video has extra metadata that the relay rejects. Use a metadata-free H.264 MP4, or attach it from the desktop app.";

export const VIDEO_UNSUPPORTED_USER_MESSAGE =
  "This video format isn't supported. Use an H.264 MP4, or attach it from the desktop app.";

export type SanitizedWebMedia = {
  bytes: Uint8Array;
  filename?: string;
  mime: string;
};

const PNG_SIGNATURE = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
const MP4_BRANDS = new Set([
  "isom",
  "iso2",
  "iso3",
  "iso4",
  "iso5",
  "iso6",
  "iso7",
  "iso8",
  "iso9",
  "mp41",
  "mp42",
  "avc1",
  "dash",
  "M4V ",
]);
const MP4_FORBIDDEN = new Set([
  "meta",
  "ilst",
  "keys",
  "data",
  "uuid",
  "xml ",
  "bxml",
  "loci",
  "\xa9xyz",
  "name",
  "chap",
]);
const MP4_ALLOWED = new Set([
  "ftyp",
  "moov",
  "mdat",
  "free",
  "skip",
  "wide",
  "trak",
  "mdia",
  "minf",
  "stbl",
  "edts",
  "dinf",
  "sinf",
  "schi",
  "udta",
  "mvhd",
  "tkhd",
  "mdhd",
  "hdlr",
  "vmhd",
  "smhd",
  "dref",
  "url ",
  "urn ",
  "stsd",
  "stts",
  "stss",
  "ctts",
  "stsc",
  "stsz",
  "stco",
  "co64",
  "sgpd",
  "sbgp",
  "sdtp",
  "elst",
]);
const MP4_CONTAINERS = new Set([
  "moov",
  "trak",
  "mdia",
  "minf",
  "stbl",
  "edts",
  "dinf",
  "sinf",
  "schi",
]);
const EMPTY_FFMPEG_UDTA = new Uint8Array([
  0, 0, 0, 0x35, 0x6d, 0x65, 0x74, 0x61, 0, 0, 0, 0, 0, 0, 0, 0x21, 0x68, 0x64,
  0x6c, 0x72, 0, 0, 0, 0, 0, 0, 0, 0, 0x6d, 0x64, 0x69, 0x72, 0x61, 0x70, 0x70,
  0x6c, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 8, 0x69, 0x6c, 0x73, 0x74,
]);

function ascii(bytes: Uint8Array, start: number, length: number): string {
  return String.fromCharCode(...bytes.subarray(start, start + length));
}

function u32be(bytes: Uint8Array, offset: number): number {
  return (
    ((bytes[offset] << 24) |
      (bytes[offset + 1] << 16) |
      (bytes[offset + 2] << 8) |
      bytes[offset + 3]) >>>
    0
  );
}

function startsWith(bytes: Uint8Array, prefix: number[] | string): boolean {
  if (typeof prefix === "string") {
    if (bytes.length < prefix.length) return false;
    for (let i = 0; i < prefix.length; i++) {
      if (bytes[i] !== prefix.charCodeAt(i)) return false;
    }
    return true;
  }
  if (bytes.length < prefix.length) return false;
  for (let i = 0; i < prefix.length; i++) {
    if (bytes[i] !== prefix[i]) return false;
  }
  return true;
}

export function sniffWebUploadKind(
  bytes: Uint8Array,
  filename?: string,
  mimeHint?: string,
): "jpeg" | "png" | "gif" | "webp" | "pdf" | "video" | "heic" | "other" {
  if (bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8)
    return "jpeg";
  if (startsWith(bytes, PNG_SIGNATURE)) return "png";
  if (startsWith(bytes, "GIF87a") || startsWith(bytes, "GIF89a")) return "gif";
  if (
    bytes.length >= 12 &&
    startsWith(bytes, "RIFF") &&
    ascii(bytes, 8, 4) === "WEBP"
  ) {
    return "webp";
  }
  if (startsWith(bytes, "%PDF")) return "pdf";
  if (looksLikeHeic(bytes)) return "heic";
  if (looksLikeIsoBmff(bytes) || isVideoHint(filename, mimeHint))
    return "video";
  return "other";
}

function isVideoHint(filename?: string, mimeHint?: string): boolean {
  if (mimeHint?.toLowerCase().startsWith("video/")) return true;
  const lower = filename?.toLowerCase() ?? "";
  return /\.(mp4|m4v|mov|webm|mkv|avi)$/.test(lower);
}

function looksLikeIsoBmff(bytes: Uint8Array): boolean {
  return bytes.length >= 12 && ascii(bytes, 4, 4) === "ftyp";
}

function looksLikeHeic(bytes: Uint8Array): boolean {
  if (!looksLikeIsoBmff(bytes)) return false;
  const brands = ftypBrands(bytes);
  return brands.some((brand) =>
    ["heic", "heix", "heif", "mif1", "msf1", "hevc"].includes(brand),
  );
}

function ftypBrands(bytes: Uint8Array): string[] {
  const size = u32be(bytes, 0);
  if (size < 16 || size > bytes.length) return [];
  const brands = [ascii(bytes, 8, 4)];
  for (let offset = 16; offset + 4 <= size; offset += 4) {
    brands.push(ascii(bytes, offset, 4));
  }
  return brands;
}

function mimeForKind(
  kind: ReturnType<typeof sniffWebUploadKind>,
  filename?: string,
  mimeHint?: string,
): string {
  switch (kind) {
    case "jpeg":
      return "image/jpeg";
    case "png":
      return "image/png";
    case "gif":
      return "image/gif";
    case "webp":
      return "image/webp";
    case "pdf":
      return "application/pdf";
    case "video":
      return mimeHint?.startsWith("video/") ? mimeHint : "video/mp4";
    case "heic":
      return "image/heic";
    default:
      return (
        mimeHint ||
        guessMimeFromFilename(filename) ||
        "application/octet-stream"
      );
  }
}

function guessMimeFromFilename(filename?: string): string | null {
  if (!filename) return null;
  const lower = filename.toLowerCase();
  if (lower.endsWith(".png")) return "image/png";
  if (lower.endsWith(".jpg") || lower.endsWith(".jpeg")) return "image/jpeg";
  if (lower.endsWith(".gif")) return "image/gif";
  if (lower.endsWith(".webp")) return "image/webp";
  if (lower.endsWith(".mp4") || lower.endsWith(".m4v")) return "video/mp4";
  if (lower.endsWith(".webm")) return "video/webm";
  if (lower.endsWith(".pdf")) return "application/pdf";
  return null;
}

function extensionForMime(mime: string): string | null {
  switch (mime) {
    case "image/jpeg":
      return "jpg";
    case "image/png":
      return "png";
    case "image/gif":
      return "gif";
    case "image/webp":
      return "webp";
    default:
      return null;
  }
}

function withMatchingExtension(
  filename: string | undefined,
  mime: string,
): string | undefined {
  if (!filename) return filename;
  const ext = extensionForMime(mime);
  if (!ext) return filename;
  return filename.replace(/\.[^.]+$/, `.${ext}`);
}

/** Sync structural strip — used by tests and as the canvas fallback. */
export function stripImageMetadataForWebUpload(
  bytes: Uint8Array,
  kind: "jpeg" | "png" | "gif" | "webp",
): Uint8Array {
  const stripped =
    kind === "jpeg"
      ? stripJpegMetadata(bytes)
      : kind === "png"
        ? stripPngMetadata(bytes)
        : kind === "gif"
          ? stripGifMetadata(bytes)
          : stripWebpMetadata(bytes);
  if (!stripped) {
    throw new Error(
      "This image could not be prepared for upload. Try another photo, or a PNG/JPEG without extra metadata.",
    );
  }
  return stripped;
}

function assertVideoWouldBeAccepted(bytes: Uint8Array): void {
  if (!looksLikeIsoBmff(bytes)) {
    throw new Error(VIDEO_UNSUPPORTED_USER_MESSAGE);
  }
  const brands = ftypBrands(bytes);
  if (brands.includes("qt  ")) {
    throw new Error(VIDEO_UNSUPPORTED_USER_MESSAGE);
  }
  if (!brands.some((brand) => MP4_BRANDS.has(brand))) {
    throw new Error(VIDEO_UNSUPPORTED_USER_MESSAGE);
  }
  walkMp4Boxes(bytes, 0, bytes.length, 0);
}

function walkMp4Boxes(
  bytes: Uint8Array,
  start: number,
  end: number,
  depth: number,
): void {
  if (depth > 32) {
    throw new Error(VIDEO_UNSUPPORTED_USER_MESSAGE);
  }
  let offset = start;
  let count = 0;
  while (offset + 8 <= end) {
    count += 1;
    if (count > 100_000) {
      throw new Error(VIDEO_UNSUPPORTED_USER_MESSAGE);
    }
    const compact = u32be(bytes, offset);
    const kind = ascii(bytes, offset + 4, 4);
    let header = 8;
    let size = compact;
    if (compact === 1) {
      if (offset + 16 > end) throw new Error(VIDEO_UNSUPPORTED_USER_MESSAGE);
      const high = u32be(bytes, offset + 8);
      const low = u32be(bytes, offset + 12);
      if (high !== 0) throw new Error(VIDEO_UNSUPPORTED_USER_MESSAGE);
      size = low;
      header = 16;
    } else if (compact === 0) {
      size = end - offset;
    }
    if (size < header || offset + size > end) {
      throw new Error(VIDEO_UNSUPPORTED_USER_MESSAGE);
    }
    if (
      kind === "\xa9xyz" ||
      MP4_FORBIDDEN.has(kind) ||
      !MP4_ALLOWED.has(kind)
    ) {
      throw new Error(VIDEO_METADATA_USER_MESSAGE);
    }
    if (kind === "udta") {
      const body = bytes.subarray(offset + header, offset + size);
      if (
        body.length !== EMPTY_FFMPEG_UDTA.length ||
        !body.every((value, index) => value === EMPTY_FFMPEG_UDTA[index])
      ) {
        throw new Error(VIDEO_METADATA_USER_MESSAGE);
      }
    } else if (MP4_CONTAINERS.has(kind)) {
      walkMp4Boxes(bytes, offset + header, offset + size, depth + 1);
    }
    offset += size;
  }
}

async function tryCanvasReencode(
  bytes: Uint8Array,
  mime: "image/jpeg" | "image/png" | "image/webp",
): Promise<{ bytes: Uint8Array; mime: string } | null> {
  if (
    typeof document === "undefined" ||
    typeof createImageBitmap !== "function"
  ) {
    return null;
  }
  if (mime === "image/png" && isAnimatedPng(bytes)) return null;
  if (mime === "image/webp" && isAnimatedWebp(bytes)) return null;
  try {
    const copy = new Uint8Array(bytes);
    const blob = new Blob([copy.buffer], { type: mime });
    const bitmap = await createImageBitmap(blob);
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, bitmap.width);
    canvas.height = Math.max(1, bitmap.height);
    const context = canvas.getContext("2d");
    if (!context) {
      bitmap.close();
      return null;
    }
    context.drawImage(bitmap, 0, 0);
    bitmap.close();
    // Always JPEG: Chrome/Safari canvas PNG still emits pHYs, which the
    // relay rejects as MetadataForbidden. Structural strip of that PNG is
    // possible, but paste/screenshots must not depend on it.
    const outBlob = await new Promise<Blob | null>((resolve) => {
      canvas.toBlob(resolve, "image/jpeg", 0.92);
    });
    if (!outBlob) return null;
    return {
      bytes: new Uint8Array(await outBlob.arrayBuffer()),
      mime: "image/jpeg",
    };
  } catch {
    return null;
  }
}

export async function sanitizeMediaForWebUpload(
  bytes: Uint8Array,
  filename?: string,
  mimeHint?: string,
): Promise<SanitizedWebMedia> {
  const kind = sniffWebUploadKind(bytes, filename, mimeHint);
  const mime = mimeForKind(kind, filename, mimeHint);

  if (kind === "heic") {
    throw new Error(
      "HEIC photos can't be uploaded in the browser. Save as JPEG or PNG, or use the desktop app.",
    );
  }
  if (kind === "video") {
    assertVideoWouldBeAccepted(bytes);
    return { bytes, filename, mime };
  }
  if (kind === "pdf" || kind === "other") {
    return { bytes, filename, mime };
  }

  if (kind === "jpeg" || kind === "png" || kind === "gif" || kind === "webp") {
    // Structural strip first. Browser canvas PNG keeps pHYs; if we re-encode
    // first, copy-paste screenshots still fail MetadataForbidden.
    try {
      const stripped = stripImageMetadataForWebUpload(bytes, kind);
      return {
        bytes: stripped,
        filename: withMatchingExtension(filename, mime),
        mime,
      };
    } catch {
      // Fall through to canvas, then strip the JPEG it produces.
    }
  }

  if (kind === "jpeg" || kind === "png" || kind === "webp") {
    const canvas = await tryCanvasReencode(
      bytes,
      kind === "jpeg"
        ? "image/jpeg"
        : kind === "png"
          ? "image/png"
          : "image/webp",
    );
    if (canvas) {
      const stripped = stripJpegMetadata(canvas.bytes);
      if (!stripped) {
        throw new Error(
          "This image could not be prepared for upload. Try another photo, or a PNG/JPEG without extra metadata.",
        );
      }
      return {
        bytes: stripped,
        filename: withMatchingExtension(filename, canvas.mime),
        mime: canvas.mime,
      };
    }
  }

  throw new Error(
    "This image could not be prepared for upload. Try another photo, or a PNG/JPEG without extra metadata.",
  );
}

function extractErrorText(error: unknown): string {
  if (error instanceof Error) return error.message;
  if (typeof error === "string") return error;
  return String(error);
}

function unwrapJsonError(text: string): string {
  const trimmed = text.trim();
  if (!trimmed.startsWith("{")) return trimmed;
  try {
    const parsed = JSON.parse(trimmed) as { error?: unknown };
    return typeof parsed.error === "string" && parsed.error
      ? parsed.error
      : trimmed;
  } catch {
    return trimmed;
  }
}

/** Map relay JSON / MetadataForbidden into a composer-safe sentence. */
export function formatWebUploadError(error: unknown): string {
  const text = unwrapJsonError(extractErrorText(error));
  if (
    text.includes("metadata or a non-canonical metadata channel") ||
    text.includes("MetadataForbidden")
  ) {
    return METADATA_FORBIDDEN_USER_MESSAGE;
  }
  if (text.includes("disallowed content type")) {
    return "That file type can't be uploaded here.";
  }
  if (text.includes("file too large")) {
    return "That file is too large to upload.";
  }
  if (text.includes("unsupported container") || text.includes("wrong codec")) {
    return VIDEO_UNSUPPORTED_USER_MESSAGE;
  }
  return text;
}
