import { cpSync, mkdirSync, readFileSync } from 'node:fs';
import type { NewProduct } from './catalog.ts';

// Reads the sample items. The database CHECK rules check each field when
// the items are inserted.
export function readSeed(file: string): NewProduct[] {
  const data: unknown = JSON.parse(readFileSync(file, 'utf8'));
  if (!Array.isArray(data)) {
    throw new Error(`${file} must hold an array of products`);
  }
  return data as NewProduct[];
}

// Copies the sample drawings. A photo that is already there belongs to the
// owners, so it is never overwritten.
export function copySeedPhotos(fromDir: string, toDir: string): void {
  mkdirSync(toDir, { recursive: true });
  cpSync(fromDir, toDir, { recursive: true, force: false, errorOnExist: false });
}
