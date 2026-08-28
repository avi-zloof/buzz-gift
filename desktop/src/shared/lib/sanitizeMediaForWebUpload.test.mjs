import assert from "node:assert/strict";
import test from "node:test";

import {
  formatWebUploadError,
  METADATA_FORBIDDEN_USER_MESSAGE,
  sanitizeMediaForWebUpload,
  stripImageMetadataForWebUpload,
  VIDEO_METADATA_USER_MESSAGE,
} from "./sanitizeMediaForWebUpload.ts";
import {
  jpegHasExif,
  pngHasTextOrExif,
  stripJpegMetadata,
  stripPngMetadata,
} from "./stripImageMetadata.ts";

function crc32(bytes) {
  let crc = 0xffffffff;
  for (const byte of bytes) {
    crc ^= byte;
    for (let bit = 0; bit < 8; bit++) {
      crc = crc & 1 ? (crc >>> 1) ^ 0xedb88320 : crc >>> 1;
    }
  }
  return (crc ^ 0xffffffff) >>> 0;
}

function pngChunk(type, data) {
  const typeBytes = Uint8Array.from(type, (char) => char.charCodeAt(0));
  const payload = new Uint8Array(typeBytes.length + data.length);
  payload.set(typeBytes);
  payload.set(data, typeBytes.length);
  const crc = crc32(payload);
  const chunk = new Uint8Array(12 + data.length);
  const length = data.length;
  chunk[0] = (length >>> 24) & 0xff;
  chunk[1] = (length >>> 16) & 0xff;
  chunk[2] = (length >>> 8) & 0xff;
  chunk[3] = length & 0xff;
  chunk.set(payload, 4);
  const crcOffset = 8 + data.length;
  chunk[crcOffset] = (crc >>> 24) & 0xff;
  chunk[crcOffset + 1] = (crc >>> 16) & 0xff;
  chunk[crcOffset + 2] = (crc >>> 8) & 0xff;
  chunk[crcOffset + 3] = crc & 0xff;
  return chunk;
}

function concat(...parts) {
  const length = parts.reduce((sum, part) => sum + part.length, 0);
  const out = new Uint8Array(length);
  let offset = 0;
  for (const part of parts) {
    out.set(part, offset);
    offset += part.length;
  }
  return out;
}

function jpegWithExif() {
  const soi = Uint8Array.of(0xff, 0xd8);
  const app1 = Uint8Array.of(
    0xff,
    0xe1,
    0x00,
    0x10,
    0x45,
    0x78,
    0x69,
    0x66,
    0x00,
    0x00,
    0x4d,
    0x4d,
    0x00,
    0x2a,
    0x00,
    0x00,
    0x00,
    0x08,
  );
  const app0 = Uint8Array.of(
    0xff,
    0xe0,
    0x00,
    0x10,
    0x4a,
    0x46,
    0x49,
    0x46,
    0x00,
    0x01,
    0x01,
    0x00,
    0x00,
    0x01,
    0x00,
    0x01,
    0x00,
    0x00,
  );
  const sof = Uint8Array.of(
    0xff,
    0xc0,
    0x00,
    0x0b,
    0x08,
    0x00,
    0x01,
    0x00,
    0x01,
    0x01,
    0x01,
    0x11,
    0x00,
  );
  const sos = Uint8Array.of(
    0xff,
    0xda,
    0x00,
    0x08,
    0x01,
    0x01,
    0x00,
    0x00,
    0x3f,
    0x00,
    0x7f,
  );
  const eoi = Uint8Array.of(0xff, 0xd9);
  return concat(soi, app1, app0, sof, sos, eoi);
}

function pngWithTextChunk() {
  const signature = Uint8Array.of(
    0x89,
    0x50,
    0x4e,
    0x47,
    0x0d,
    0x0a,
    0x1a,
    0x0a,
  );
  const ihdr = pngChunk(
    "IHDR",
    Uint8Array.of(0, 0, 0, 1, 0, 0, 0, 1, 8, 2, 0, 0, 0),
  );
  const text = pngChunk(
    "tEXt",
    Uint8Array.from("Comment\0phone photo from iOS", (char) =>
      char.charCodeAt(0),
    ),
  );
  const idat = pngChunk("IDAT", Uint8Array.of(0x78, 0x9c, 0x63, 0x00, 0x00));
  const iend = pngChunk("IEND", new Uint8Array());
  return concat(signature, ihdr, text, idat, iend);
}

function pngWithPhysChunk() {
  const signature = Uint8Array.of(
    0x89,
    0x50,
    0x4e,
    0x47,
    0x0d,
    0x0a,
    0x1a,
    0x0a,
  );
  const ihdr = pngChunk(
    "IHDR",
    Uint8Array.of(0, 0, 0, 1, 0, 0, 0, 1, 8, 2, 0, 0, 0),
  );
  // Chrome canvas PNG: pixels-per-meter. Relay rejects this chunk.
  const phys = pngChunk(
    "pHYs",
    Uint8Array.of(0, 0, 0x0e, 0xc3, 0, 0, 0x0e, 0xc3, 1),
  );
  const idat = pngChunk("IDAT", Uint8Array.of(0x78, 0x9c, 0x63, 0x00, 0x00));
  const iend = pngChunk("IEND", new Uint8Array());
  return concat(signature, ihdr, phys, idat, iend);
}

function pngHasChunk(bytes, type) {
  let offset = 8;
  while (offset + 8 <= bytes.length) {
    const length =
      ((bytes[offset] << 24) |
        (bytes[offset + 1] << 16) |
        (bytes[offset + 2] << 8) |
        bytes[offset + 3]) >>>
      0;
    const kind = String.fromCharCode(...bytes.subarray(offset + 4, offset + 8));
    if (kind === type) return true;
    offset += 12 + length;
  }
  return false;
}

function mp4WithMetaBox() {
  const ftyp = Uint8Array.of(
    0,
    0,
    0,
    20,
    0x66,
    0x74,
    0x79,
    0x70,
    0x69,
    0x73,
    0x6f,
    0x6d,
    0,
    0,
    0,
    0,
    0x69,
    0x73,
    0x6f,
    0x6d,
  );
  const meta = Uint8Array.of(0, 0, 0, 8, 0x6d, 0x65, 0x74, 0x61);
  return concat(ftyp, meta);
}

function cleanMp4Skeleton() {
  const ftyp = Uint8Array.of(
    0,
    0,
    0,
    20,
    0x66,
    0x74,
    0x79,
    0x70,
    0x69,
    0x73,
    0x6f,
    0x6d,
    0,
    0,
    0,
    0,
    0x69,
    0x73,
    0x6f,
    0x6d,
  );
  const moov = Uint8Array.of(0, 0, 0, 8, 0x6d, 0x6f, 0x6f, 0x76);
  const mdat = Uint8Array.of(0, 0, 0, 8, 0x6d, 0x64, 0x61, 0x74);
  return concat(ftyp, moov, mdat);
}

test("JPEG APP1/EXIF is stripped and the output has no Exif marker", () => {
  const dirty = jpegWithExif();
  assert.equal(jpegHasExif(dirty), true);
  const clean = stripJpegMetadata(dirty);
  assert.ok(clean);
  assert.equal(jpegHasExif(clean), false);
  assert.equal(clean[0], 0xff);
  assert.equal(clean[1], 0xd8);
  assert.equal(clean[clean.length - 2], 0xff);
  assert.equal(clean[clean.length - 1], 0xd9);
});

test("PNG ancillary tEXt chunk is stripped", () => {
  const dirty = pngWithTextChunk();
  assert.equal(pngHasTextOrExif(dirty), true);
  const clean = stripPngMetadata(dirty);
  assert.ok(clean);
  assert.equal(pngHasTextOrExif(clean), false);
  assert.equal(
    String.fromCharCode(...clean.subarray(0, 8)),
    "\x89PNG\r\n\x1a\n",
  );
});

test("sanitizeMediaForWebUpload strips JPEG EXIF without canvas", async () => {
  const dirty = jpegWithExif();
  const result = await sanitizeMediaForWebUpload(
    dirty,
    "photo.jpg",
    "image/jpeg",
  );
  assert.equal(result.mime, "image/jpeg");
  assert.equal(jpegHasExif(result.bytes), false);
});

test("sanitizeMediaForWebUpload strips PNG text without canvas", async () => {
  const dirty = pngWithTextChunk();
  const result = await sanitizeMediaForWebUpload(
    dirty,
    "shot.png",
    "image/png",
  );
  assert.equal(result.mime, "image/png");
  assert.equal(pngHasTextOrExif(result.bytes), false);
});

test("sanitizeMediaForWebUpload strips canvas-style PNG pHYs", async () => {
  const dirty = pngWithPhysChunk();
  assert.equal(pngHasChunk(dirty, "pHYs"), true);
  const result = await sanitizeMediaForWebUpload(
    dirty,
    "paste.png",
    "image/png",
  );
  assert.equal(result.mime, "image/png");
  assert.equal(pngHasChunk(result.bytes, "pHYs"), false);
});

test("PDFs are not rewritten", async () => {
  const pdf = Uint8Array.from("%PDF-1.4\n1 0 obj<<>>endobj\n%%EOF", (char) =>
    char.charCodeAt(0),
  );
  const result = await sanitizeMediaForWebUpload(
    pdf,
    "notes.pdf",
    "application/pdf",
  );
  assert.equal(result.mime, "application/pdf");
  assert.deepEqual(result.bytes, pdf);
});

test("videos with a meta box fail clearly instead of being rewritten", async () => {
  const dirty = mp4WithMetaBox();
  await assert.rejects(
    () => sanitizeMediaForWebUpload(dirty, "clip.mp4", "video/mp4"),
    (error) => {
      assert.equal(error instanceof Error, true);
      assert.equal(error.message, VIDEO_METADATA_USER_MESSAGE);
      return true;
    },
  );
});

test("metadata-free MP4 skeletons pass through unchanged", async () => {
  const clean = cleanMp4Skeleton();
  const result = await sanitizeMediaForWebUpload(
    clean,
    "clip.mp4",
    "video/mp4",
  );
  assert.deepEqual(result.bytes, clean);
});

test("formatWebUploadError unwraps relay JSON MetadataForbidden", () => {
  assert.equal(
    formatWebUploadError(
      new Error(
        '{"error":"media contains metadata or a non-canonical metadata channel"}',
      ),
    ),
    METADATA_FORBIDDEN_USER_MESSAGE,
  );
  assert.equal(
    formatWebUploadError(
      '{"error":"media contains metadata or a non-canonical metadata channel"}',
    ),
    METADATA_FORBIDDEN_USER_MESSAGE,
  );
});

test("formatWebUploadError leaves unrelated messages readable", () => {
  assert.equal(
    formatWebUploadError(new Error("network timeout")),
    "network timeout",
  );
});

test("stripImageMetadataForWebUpload rejects unparseable JPEG", () => {
  assert.throws(
    () =>
      stripImageMetadataForWebUpload(Uint8Array.of(0xff, 0xd8, 0x00), "jpeg"),
    /could not be prepared/,
  );
});
