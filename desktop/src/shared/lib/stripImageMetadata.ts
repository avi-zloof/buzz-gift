/**
 * Structural image metadata strippers for the web upload path.
 *
 * The relay (`buzz-media`) rejects EXIF/ICC/XMP and other non-canonical
 * metadata channels. Desktop Rust re-encodes before PUT; the browser has no
 * equivalent pipeline, so these helpers drop the same channels the validator
 * forbids. Animated GIF/PNG/WebP are copied frame-for-frame (re-encoding
 * would flatten them).
 */

const PNG_SIGNATURE = new Uint8Array([
  0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a,
]);
const PNG_SNAPSHOT_KEYWORDS = ["buzz_agent_snapshot", "buzz_team_snapshot"];
const PNG_ALLOWED_ANCILLARY = new Set([
  "cHRM",
  "gAMA",
  "sBIT",
  "sRGB",
  "bKGD",
  "hIST",
  "tRNS",
  "sPLT",
  "acTL",
  "fcTL",
  "fdAT",
]);
const WEBP_ALLOWED = new Set(["VP8 ", "VP8L", "VP8X", "ALPH", "ANIM", "ANMF"]);
const WEBP_METADATA_FLAGS = 0x20 | 0x08 | 0x04;

function bytesEqual(left: Uint8Array, right: Uint8Array): boolean {
  if (left.length !== right.length) return false;
  for (let i = 0; i < left.length; i++) {
    if (left[i] !== right[i]) return false;
  }
  return true;
}

function ascii(bytes: Uint8Array, start: number, length: number): string {
  return String.fromCharCode(...bytes.subarray(start, start + length));
}

function u16be(bytes: Uint8Array, offset: number): number {
  return (bytes[offset] << 8) | bytes[offset + 1];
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

function u32le(bytes: Uint8Array, offset: number): number {
  return (
    (bytes[offset] |
      (bytes[offset + 1] << 8) |
      (bytes[offset + 2] << 16) |
      (bytes[offset + 3] << 24)) >>>
    0
  );
}

function concatBytes(parts: Uint8Array[]): Uint8Array {
  const length = parts.reduce((sum, part) => sum + part.length, 0);
  const out = new Uint8Array(length);
  let offset = 0;
  for (const part of parts) {
    out.set(part, offset);
    offset += part.length;
  }
  return out;
}

function isCanonicalJfif(payload: Uint8Array): boolean {
  if (payload.length < 14) return false;
  if (ascii(payload, 0, 5) !== "JFIF\0") return false;
  return payload.length === 14 + 3 * payload[12] * payload[13];
}

function isCanonicalAdobe(payload: Uint8Array): boolean {
  return payload.length === 12 && ascii(payload, 0, 5) === "Adobe";
}

/** Drop JPEG APP1–APP13/APP15/COM and non-canonical APP0/APP14. */
export function stripJpegMetadata(bytes: Uint8Array): Uint8Array | null {
  if (bytes.length < 4 || bytes[0] !== 0xff || bytes[1] !== 0xd8) {
    return null;
  }

  const parts: Uint8Array[] = [bytes.subarray(0, 2)];
  let i = 2;
  let inScan = false;
  let scanStart = -1;

  const flushScan = (end: number) => {
    if (scanStart >= 0 && end > scanStart) {
      parts.push(bytes.subarray(scanStart, end));
      scanStart = -1;
    }
  };

  while (i < bytes.length) {
    if (bytes[i] !== 0xff) {
      if (!inScan) return null;
      if (scanStart < 0) scanStart = i;
      i += 1;
      continue;
    }
    const markerAt = i;
    while (i < bytes.length && bytes[i] === 0xff) {
      i += 1;
    }
    if (i >= bytes.length) return null;
    const marker = bytes[i];
    i += 1;
    if (inScan && marker === 0x00) {
      if (scanStart < 0) scanStart = markerAt;
      continue;
    }
    if ((marker >= 0xd0 && marker <= 0xd7) || marker === 0x01) {
      if (scanStart < 0) scanStart = markerAt;
      continue;
    }
    if (marker === 0xd9) {
      flushScan(markerAt);
      parts.push(new Uint8Array([0xff, 0xd9]));
      return concatBytes(parts);
    }
    if (marker === 0xd8) return null;
    if (i + 2 > bytes.length) return null;
    const len = u16be(bytes, i);
    if (len < 2) return null;
    const end = i + len;
    if (end > bytes.length) return null;
    const payload = bytes.subarray(i + 2, end);
    const drop =
      (marker >= 0xe1 && marker <= 0xed) ||
      marker === 0xef ||
      marker === 0xfe ||
      (marker === 0xe0 && !isCanonicalJfif(payload)) ||
      (marker === 0xee && !isCanonicalAdobe(payload));
    if (inScan) flushScan(markerAt);
    if (!drop) {
      parts.push(bytes.subarray(markerAt, end));
    }
    i = end;
    inScan = marker === 0xda;
    if (inScan) scanStart = end;
  }
  return null;
}

function isSnapshotTextChunk(payload: Uint8Array): boolean {
  return PNG_SNAPSHOT_KEYWORDS.some((keyword) => {
    if (payload.length <= keyword.length) return false;
    for (let i = 0; i < keyword.length; i++) {
      if (payload[i] !== keyword.charCodeAt(i)) return false;
    }
    return payload[keyword.length] === 0;
  });
}

/** Keep critical + known rendering PNG chunks; drop tEXt/eXIf/iCCP/etc. */
export function stripPngMetadata(bytes: Uint8Array): Uint8Array | null {
  if (bytes.length < 8 || !bytesEqual(bytes.subarray(0, 8), PNG_SIGNATURE)) {
    return null;
  }

  const parts: Uint8Array[] = [bytes.subarray(0, 8)];
  let offset = 8;
  let sawIend = false;
  let sawSnapshot = false;

  while (offset < bytes.length) {
    if (offset + 12 > bytes.length) return null;
    const length = u32be(bytes, offset);
    const end = offset + 12 + length;
    if (end > bytes.length) return null;
    const kind = ascii(bytes, offset + 4, 4);
    const payload = bytes.subarray(offset + 8, end - 4);
    const chunk = bytes.subarray(offset, end);
    const ancillary = (chunk[4] & 0x20) !== 0;
    const keep =
      !ancillary ||
      PNG_ALLOWED_ANCILLARY.has(kind) ||
      (kind === "tEXt" && !sawSnapshot && isSnapshotTextChunk(payload));
    if (kind === "tEXt" && keep) sawSnapshot = true;
    if (keep) parts.push(chunk);
    offset = end;
    if (kind === "IEND") {
      sawIend = true;
      break;
    }
  }
  if (!sawIend) return null;
  return concatBytes(parts);
}

export function stripWebpMetadata(bytes: Uint8Array): Uint8Array | null {
  if (
    bytes.length < 12 ||
    ascii(bytes, 0, 4) !== "RIFF" ||
    ascii(bytes, 8, 4) !== "WEBP"
  ) {
    return null;
  }

  const chunks: Uint8Array[] = [];
  let offset = 12;
  while (offset < bytes.length) {
    if (offset + 8 > bytes.length) return null;
    const kind = ascii(bytes, offset, 4);
    const length = u32le(bytes, offset + 4);
    const padded = length + (length & 1);
    const end = offset + 8 + padded;
    if (end > bytes.length) return null;
    if (!WEBP_ALLOWED.has(kind)) {
      offset = end;
      continue;
    }
    if (kind === "VP8X") {
      const copy = new Uint8Array(bytes.subarray(offset, end));
      if (copy.length > 8) {
        copy[8] = copy[8] & ~WEBP_METADATA_FLAGS;
      }
      chunks.push(copy);
    } else {
      chunks.push(bytes.subarray(offset, end));
    }
    offset = end;
  }

  const payloadLen = chunks.reduce((sum, chunk) => sum + chunk.length, 0);
  const out = new Uint8Array(12 + payloadLen);
  out.set([0x52, 0x49, 0x46, 0x46], 0);
  const riffSize = 4 + payloadLen;
  out[4] = riffSize & 0xff;
  out[5] = (riffSize >>> 8) & 0xff;
  out[6] = (riffSize >>> 16) & 0xff;
  out[7] = (riffSize >>> 24) & 0xff;
  out.set([0x57, 0x45, 0x42, 0x50], 8);
  let cursor = 12;
  for (const chunk of chunks) {
    out.set(chunk, cursor);
    cursor += chunk.length;
  }
  return out;
}

function gifSubBlocksEnd(body: Uint8Array, start: number): number | null {
  let i = start;
  while (i < body.length) {
    const len = body[i];
    i += 1;
    if (len === 0) return i;
    i += len;
    if (i > body.length) return null;
  }
  return null;
}

/** Drop GIF comment / plain-text / non-looping application extensions. */
export function stripGifMetadata(bytes: Uint8Array): Uint8Array | null {
  if (
    bytes.length < 13 ||
    (ascii(bytes, 0, 6) !== "GIF87a" && ascii(bytes, 0, 6) !== "GIF89a")
  ) {
    return null;
  }

  const packed = bytes[10];
  let i = 13;
  if ((packed & 0x80) !== 0) {
    const tableLen = 3 << ((packed & 0x07) + 1);
    i += tableLen;
    if (i > bytes.length) return null;
  }

  const parts: Uint8Array[] = [bytes.subarray(0, i)];
  while (i < bytes.length) {
    const introducer = bytes[i];
    if (introducer === 0x2c) {
      if (i + 10 > bytes.length) return null;
      const imagePacked = bytes[i + 9];
      let end = i + 10;
      if ((imagePacked & 0x80) !== 0) {
        end += 3 << ((imagePacked & 0x07) + 1);
      }
      end += 1;
      const dataEnd = gifSubBlocksEnd(bytes, end);
      if (dataEnd === null) return null;
      parts.push(bytes.subarray(i, dataEnd));
      i = dataEnd;
      continue;
    }
    if (introducer === 0x21) {
      const label = bytes[i + 1];
      const start = i;
      i += 2;
      if (label === 0xf9) {
        if (bytes[i] !== 4 || i + 6 > bytes.length || bytes[i + 5] !== 0) {
          return null;
        }
        i += 6;
        parts.push(bytes.subarray(start, i));
        continue;
      }
      if (label === 0xff) {
        if (bytes[i] !== 11 || i + 12 > bytes.length) return null;
        const app = ascii(bytes, i + 1, 11);
        const keep = app === "NETSCAPE2.0" || app === "ANIMEXTS1.0";
        const dataStart = i + 12;
        const dataEnd = gifSubBlocksEnd(bytes, dataStart);
        if (dataEnd === null) return null;
        if (keep) {
          if (
            bytes[dataStart] !== 3 ||
            bytes[dataStart + 1] !== 1 ||
            dataStart + 5 > bytes.length
          ) {
            return null;
          }
          parts.push(bytes.subarray(start, dataStart + 4), new Uint8Array([0]));
        }
        i = dataEnd;
        continue;
      }
      const skipped = gifSubBlocksEnd(bytes, i);
      if (skipped === null) return null;
      i = skipped;
      continue;
    }
    if (introducer === 0x3b) {
      parts.push(new Uint8Array([0x3b]));
      return concatBytes(parts);
    }
    return null;
  }
  return null;
}

export function isAnimatedPng(bytes: Uint8Array): boolean {
  if (bytes.length < 8 || !bytesEqual(bytes.subarray(0, 8), PNG_SIGNATURE)) {
    return false;
  }
  let offset = 8;
  while (offset + 8 <= bytes.length) {
    const length = u32be(bytes, offset);
    const kind = ascii(bytes, offset + 4, 4);
    if (kind === "acTL") return true;
    const end = offset + 12 + length;
    if (end > bytes.length) return false;
    offset = end;
  }
  return false;
}

export function isAnimatedWebp(bytes: Uint8Array): boolean {
  if (
    bytes.length < 12 ||
    ascii(bytes, 0, 4) !== "RIFF" ||
    ascii(bytes, 8, 4) !== "WEBP"
  ) {
    return false;
  }
  let offset = 12;
  while (offset + 8 <= bytes.length) {
    const kind = ascii(bytes, offset, 4);
    if (kind === "ANIM" || kind === "ANMF") return true;
    const length = u32le(bytes, offset + 4);
    offset += 8 + length + (length & 1);
  }
  return false;
}

export function jpegHasExif(bytes: Uint8Array): boolean {
  for (let i = 0; i + 6 <= bytes.length; i++) {
    if (
      bytes[i] === 0x45 &&
      bytes[i + 1] === 0x78 &&
      bytes[i + 2] === 0x69 &&
      bytes[i + 3] === 0x66 &&
      bytes[i + 4] === 0x00 &&
      bytes[i + 5] === 0x00
    ) {
      return true;
    }
  }
  return false;
}

export function pngHasTextOrExif(bytes: Uint8Array): boolean {
  if (bytes.length < 8 || !bytesEqual(bytes.subarray(0, 8), PNG_SIGNATURE)) {
    return false;
  }
  let offset = 8;
  while (offset + 8 <= bytes.length) {
    const length = u32be(bytes, offset);
    const kind = ascii(bytes, offset + 4, 4);
    if (
      kind === "tEXt" ||
      kind === "zTXt" ||
      kind === "iTXt" ||
      kind === "eXIf"
    ) {
      const payload = bytes.subarray(offset + 8, offset + 8 + length);
      if (kind !== "tEXt" || !isSnapshotTextChunk(payload)) return true;
    }
    offset += 12 + length;
  }
  return false;
}
