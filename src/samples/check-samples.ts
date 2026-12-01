// Checks every sample product before the first start writes anything
// (FR-023, data-model.md → "Checks before the first start").
// It lists every error of every product, not only the first.
import { type GroupCode, isGroupCode } from '../catalog/groups.ts';
import type { PhotoType, ProductPhoto } from '../catalog/product.ts';
import { PHOTO_FILE_NAME } from './read-samples.ts';

export type CheckedSample = {
  groupCode: GroupCode;
  name: string;
  shortText: string;
  priceCzk: number;
  stock: number;
  photo?: ProductPhoto;
};

export type CheckResult = {
  products: CheckedSample[];
  errors: string[];
};

/** The biggest photo, in bytes: 2 MB. */
export const MAX_PHOTO_BYTES = 2_097_152;

export function checkSamples(
  entries: readonly unknown[],
  readPhoto: (fileName: string) => Uint8Array | undefined,
): CheckResult {
  const products: CheckedSample[] = [];
  const errors: string[] = [];

  entries.forEach((entry, index) => {
    const fields: Record<string, unknown> =
      typeof entry === 'object' && entry !== null && !Array.isArray(entry)
        ? (entry as Record<string, unknown>)
        : {};
    const parts: string[] = [];

    const name = fields.name;
    const hasName = typeof name === 'string' && name.trim() !== '';
    if (!hasName) parts.push('has no name.');

    const group = fields.group;
    if (!isGroupCode(group)) {
      const shown = group === undefined || group === null ? '' : String(group);
      parts.push(`the group "${shown}" is unknown. Use green, black, oolong, herbal, or teaware.`);
    }

    const text = fields.text;
    if (typeof text !== 'string' || text.trim() === '') parts.push('has no short text.');

    const price = fields.priceCzk;
    if (price === undefined || price === null) {
      parts.push('has no price.');
    } else if (!Number.isInteger(price)) {
      parts.push('the price must be a whole number of korunas.');
    } else if ((price as number) <= 0) {
      parts.push('the price must be more than 0 Kč.');
    }

    const stock = fields.stock;
    if (stock === undefined || stock === null) {
      parts.push('has no stock.');
    } else if (!Number.isInteger(stock)) {
      parts.push('the stock must be a whole number.');
    } else if ((stock as number) < 0) {
      parts.push('the stock cannot be below 0.');
    }

    let photo: ProductPhoto | undefined;
    if (fields.photo !== undefined) {
      const result = checkPhoto(fields.photo, readPhoto);
      if (typeof result === 'string') parts.push(result);
      else photo = result;
    }

    const start = `Sample product ${index + 1}${hasName ? ` ("${name}")` : ''}`;
    for (const part of parts) {
      errors.push(part.startsWith('has ') ? `${start} ${part}` : `${start}: ${part}`);
    }

    if (parts.length === 0) {
      // Every check passed, so these casts hold.
      products.push({
        groupCode: group as GroupCode,
        name: name as string,
        shortText: text as string,
        priceCzk: price as number,
        stock: stock as number,
        ...(photo ? { photo } : {}),
      });
    }
  });

  return { products, errors };
}

/** Gives the photo, or the error text. */
function checkPhoto(
  value: unknown,
  readPhoto: (fileName: string) => Uint8Array | undefined,
): ProductPhoto | string {
  const fileName = String(value);
  const bytes =
    typeof value === 'string' && PHOTO_FILE_NAME.test(value) ? readPhoto(value) : undefined;
  if (!bytes) return `the photo "${fileName}" is not in samples/photos.`;
  const mimeType = photoType(bytes);
  if (!mimeType) return `the photo "${fileName}" is not a JPEG, PNG, or WebP image.`;
  if (bytes.length > MAX_PHOTO_BYTES) return `the photo "${fileName}" is bigger than 2 MB.`;
  return { mimeType, bytes };
}

const PNG_START = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];

/** Finds the photo type from the first bytes, not from the file name (research R13). */
export function photoType(bytes: Uint8Array): PhotoType | undefined {
  const startsWith = (expected: readonly number[], offset = 0): boolean =>
    expected.every((byte, i) => bytes[offset + i] === byte);
  const ascii = (text: string): number[] => [...text].map((c) => c.charCodeAt(0));

  if (startsWith([0xff, 0xd8, 0xff])) return 'image/jpeg';
  if (startsWith(PNG_START)) return 'image/png';
  if (startsWith(ascii('RIFF')) && startsWith(ascii('WEBP'), 8)) return 'image/webp';
  return undefined;
}
