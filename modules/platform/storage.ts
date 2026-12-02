import { mkdir, readFile, writeFile } from "node:fs/promises";
import { randomUUID } from "node:crypto";
import path from "node:path";

export const MAX_PHOTO_BYTES = 2 * 1024 * 1024;

const TYPES: Record<string, { ext: string; magic: (b: Uint8Array) => boolean }> = {
  "image/jpeg": { ext: "jpg", magic: (b) => b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff },
  "image/png": {
    ext: "png",
    magic: (b) => b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47,
  },
  "image/webp": {
    ext: "webp",
    magic: (b) =>
      String.fromCharCode(...b.slice(0, 4)) === "RIFF" && String.fromCharCode(...b.slice(8, 12)) === "WEBP",
  },
};

export const MIME_BY_EXT: Record<string, string> = { jpg: "image/jpeg", png: "image/png", webp: "image/webp" };

export type PhotoCheck = { ok: true; ext: string } | { ok: false; message: string };

export function checkPhoto(type: string, bytes: Uint8Array): PhotoCheck {
  const t = TYPES[type];
  if (!t || !t.magic(bytes)) return { ok: false, message: "Photo must be a JPEG, PNG or WebP image." };
  if (bytes.byteLength > MAX_PHOTO_BYTES) return { ok: false, message: "Photo must be 2 MB or smaller." };
  return { ok: true, ext: t.ext };
}

function dir(): string {
  return process.env.UPLOAD_DIR ?? "./data/uploads";
}

/** Storage adapter: local disk here; production swaps in object storage behind the same two calls. */
export async function savePhoto(bytes: Uint8Array, ext: string): Promise<string> {
  const name = `${randomUUID()}.${ext}`;
  await mkdir(dir(), { recursive: true });
  await writeFile(path.join(dir(), name), bytes);
  return `/uploads/${name}`;
}

export async function readPhoto(name: string): Promise<Buffer | null> {
  if (!/^[0-9a-f-]{36}\.(jpg|png|webp)$/.test(name)) return null;
  try {
    return await readFile(path.join(dir(), name));
  } catch {
    return null;
  }
}
