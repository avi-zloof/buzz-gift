import { getIdentity, signWebRelayEvent } from "@/shared/api/tauriIdentity";
import type { BlobDescriptor } from "@/shared/api/tauri";
import { getWebRelayHttpUrl } from "@/shared/platform/webRelayConfig";

const BLOSSOM_UPLOAD_KIND = 24242;

function extractServerAuthority(baseUrl: string): string | null {
  try {
    return new URL(baseUrl).host;
  } catch {
    return null;
  }
}

async function sha256Hex(bytes: Uint8Array): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", bufferSource(bytes));
  return [...new Uint8Array(digest)]
    .map((byte) => byte.toString(16).padStart(2, "0"))
    .join("");
}

function bufferSource(bytes: Uint8Array): ArrayBuffer {
  const copy = new Uint8Array(bytes);
  return copy.buffer;
}

async function signBlossomUploadAuth(
  sha256: string,
  expirySecs: number,
): Promise<string> {
  const now = Math.floor(Date.now() / 1000);
  const tags: string[][] = [
    ["t", "upload"],
    ["x", sha256],
    ["expiration", String(now + expirySecs)],
  ];
  const server = extractServerAuthority(getWebRelayHttpUrl());
  if (server) {
    tags.push(["server", server]);
  }
  const event = await signWebRelayEvent({
    kind: BLOSSOM_UPLOAD_KIND,
    content: "Upload buzz-media",
    tags,
  });
  return btoa(JSON.stringify(event))
    .replaceAll("+", "-")
    .replaceAll("/", "_")
    .replace(/=+$/, "");
}

async function assertOk(response: Response) {
  if (response.ok) {
    return;
  }
  const body = await response.text();
  throw new Error(body || `Upload failed with ${response.status}`);
}

export async function webUploadMediaBytes(
  data: number[] | Uint8Array,
  filename?: string,
): Promise<BlobDescriptor> {
  await getIdentity();
  const bytes = Uint8Array.from(data);
  const sha256 = await sha256Hex(bytes);
  const mime =
    guessMimeFromFilename(filename) ??
    (bytes[0] === 0xff && bytes[1] === 0xd8
      ? "image/jpeg"
      : "application/octet-stream");
  const expirySecs = mime.startsWith("video/") ? 3600 : 300;
  const authHeader = `Nostr ${await signBlossomUploadAuth(sha256, expirySecs)}`;
  const baseUrl = getWebRelayHttpUrl();

  let response = await fetch(`${baseUrl}/upload`, {
    method: "PUT",
    headers: {
      Authorization: authHeader,
      "Content-Type": mime,
      "Content-Length": String(bytes.length),
      "X-Content-Type": mime,
      "X-SHA-256": sha256,
      ...(filename ? { "X-Filename": filename } : {}),
    },
    body: bufferSource(bytes),
  });

  if (response.status === 404 || response.status === 405) {
    response = await fetch(`${baseUrl}/upload`, {
      method: "POST",
      headers: {
        Authorization: authHeader,
        "Content-Type": mime,
        "Content-Length": String(bytes.length),
        "X-Content-Type": mime,
        "X-SHA-256": sha256,
        ...(filename ? { "X-Filename": filename } : {}),
      },
      body: bufferSource(bytes),
    });
  }

  await assertOk(response);
  const descriptor = (await response.json()) as BlobDescriptor;
  if (filename && !descriptor.filename) {
    descriptor.filename = filename;
  }
  return descriptor;
}

function guessMimeFromFilename(filename?: string): string | null {
  if (!filename) {
    return null;
  }
  const lower = filename.toLowerCase();
  if (lower.endsWith(".png")) return "image/png";
  if (lower.endsWith(".jpg") || lower.endsWith(".jpeg")) return "image/jpeg";
  if (lower.endsWith(".gif")) return "image/gif";
  if (lower.endsWith(".webp")) return "image/webp";
  if (lower.endsWith(".mp4")) return "video/mp4";
  if (lower.endsWith(".webm")) return "video/webm";
  if (lower.endsWith(".pdf")) return "application/pdf";
  return null;
}

export async function webUploadMediaFile(file: File): Promise<BlobDescriptor> {
  const bytes = new Uint8Array(await file.arrayBuffer());
  return webUploadMediaBytes(bytes, file.name);
}
