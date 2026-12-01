// Product photos are rows in the data file (AD-21): bytes, type and SHA-256.
// There are no image files on disk.

import { createHash } from 'node:crypto';
import type { Db } from '../db/index.ts';

export type ImageType = 'image/jpeg' | 'image/png' | 'image/webp';

// What a page needs to link a photo.
export type PhotoRef = {
  id: number;
  sha256: string;
  contentType: ImageType;
};

export type Photo = PhotoRef & {
  productId: number;
  bytes: Uint8Array;
};

export type AddPhotoResult = { ok: true; photo: PhotoRef } | { ok: false; reason: 'unknown-type' };

const imageTypes: readonly ImageType[] = ['image/jpeg', 'image/png', 'image/webp'];

const pngSignature = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];

function startsWith(bytes: Uint8Array, expected: readonly number[], offset = 0): boolean {
  if (bytes.length < offset + expected.length) return false;
  return expected.every((byte, i) => bytes[offset + i] === byte);
}

function ascii(text: string): number[] {
  return [...text].map((char) => char.charCodeAt(0));
}

// The image type from the bytes' magic numbers only; never from a name or a
// header the sender chose.
export function imageTypeOf(bytes: Uint8Array): ImageType | undefined {
  if (startsWith(bytes, [0xff, 0xd8, 0xff])) return 'image/jpeg';
  if (startsWith(bytes, pngSignature)) return 'image/png';
  if (startsWith(bytes, ascii('RIFF')) && startsWith(bytes, ascii('WEBP'), 8)) return 'image/webp';
  return undefined;
}

function toImageType(value: string): ImageType {
  const type = imageTypes.find((known) => known === value);
  if (type === undefined) throw new Error(`unknown photo type in the data file: ${value}`);
  return type;
}

// Stores a new photo row for the product. A replaced photo is a new row, so
// its URL changes.
export function addPhoto(db: Db, productId: number, bytes: Uint8Array): AddPhotoResult {
  const contentType = imageTypeOf(bytes);
  if (contentType === undefined) return { ok: false, reason: 'unknown-type' };
  const sha256 = createHash('sha256').update(bytes).digest('hex');
  const { lastInsertRowid } = db
    .prepare('INSERT INTO photos (product_id, content_type, sha256, bytes) VALUES (?, ?, ?, ?)')
    .run(productId, contentType, sha256, bytes);
  return { ok: true, photo: { id: Number(lastInsertRowid), sha256, contentType } };
}

type PhotoRow = { id: number; product_id: number; content_type: string; sha256: string; bytes: Uint8Array };

export function getPhoto(db: Db, id: number): Photo | undefined {
  if (!Number.isSafeInteger(id)) return undefined;
  const row = db
    .prepare('SELECT id, product_id, content_type, sha256, bytes FROM photos WHERE id = ?')
    .get(id) as PhotoRow | undefined;
  if (row === undefined) return undefined;
  return {
    id: row.id,
    productId: row.product_id,
    contentType: toImageType(row.content_type),
    sha256: row.sha256,
    bytes: row.bytes,
  };
}

type PhotoRefRow = { id: number; content_type: string; sha256: string };

// The product's newest photo (the highest id), or null when it has none.
export function newestPhoto(db: Db, productId: number): PhotoRef | null {
  const row = db
    .prepare('SELECT id, content_type, sha256 FROM photos WHERE product_id = ? ORDER BY id DESC LIMIT 1')
    .get(productId) as PhotoRefRow | undefined;
  if (row === undefined) return null;
  return { id: row.id, sha256: row.sha256, contentType: toImageType(row.content_type) };
}
