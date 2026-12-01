// Reads the sample products and their photo files (research R7).
// It does not check them. check-samples.ts does that.
import fs from 'node:fs';
import path from 'node:path';
import { StartError } from '../messages.ts';

/** A photo file name in samples/photos (contracts/sample-products.schema.json). */
export const PHOTO_FILE_NAME = /^[A-Za-z0-9][A-Za-z0-9._-]*\.(jpg|jpeg|png|webp)$/;

export type SampleSource = {
  /** The entries of the `products` list, unchecked. */
  entries: unknown[];
  /** The bytes of samples/photos/<fileName>, or undefined. */
  readPhoto(fileName: string): Uint8Array | undefined;
};

export function readSamples(samplesDir: string): SampleSource {
  const file = path.join(samplesDir, 'products.json');
  let data: unknown;
  try {
    data = JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch (error) {
    throw new StartError('samples-unreadable', { cause: error });
  }
  const products =
    typeof data === 'object' && data !== null
      ? (data as { products?: unknown }).products
      : undefined;
  if (!Array.isArray(products)) {
    throw new StartError('samples-unreadable', {
      cause: new Error(`${file} has no "products" list.`),
    });
  }

  const photosDir = path.join(samplesDir, 'photos');
  return {
    entries: products,
    readPhoto(fileName) {
      // The pattern allows no folder part, so no path can leave the folder.
      if (!PHOTO_FILE_NAME.test(fileName)) return undefined;
      try {
        return fs.readFileSync(path.join(photosDir, fileName));
      } catch {
        return undefined;
      }
    },
  };
}
