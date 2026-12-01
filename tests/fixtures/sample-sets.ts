// Test helper: each test writes its own sample set to a temp folder, so no
// binary test photos live in the repo, and each case sits next to its test.
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { createCatalogStore } from '../../src/db/catalog-store.ts';
import { openDatabase } from '../../src/db/database.ts';
import { migrate } from '../../src/db/migrations.ts';
import { createApp } from '../../src/web/app.ts';

/** A valid 1×1 PNG. */
export const TINY_PNG = new Uint8Array(
  Buffer.from(
    'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==',
    'base64',
  ),
);

/** Bytes with a JPEG start. The store checks only the first bytes. */
export const TINY_JPEG = new Uint8Array([
  0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46, 0x00, 0x01, 0xff, 0xd9,
]);

/** Bytes with a WebP start: RIFF, 4 size bytes, WEBP, VP8. */
export const TINY_WEBP = new Uint8Array(
  Buffer.concat([
    Buffer.from('RIFF', 'latin1'),
    Buffer.from([0x14, 0x00, 0x00, 0x00]),
    Buffer.from('WEBPVP8 ', 'latin1'),
    Buffer.alloc(8),
  ]),
);

/** A valid sample product. Pass fields to change or add. */
export function sample(fields: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    name: 'Sencha',
    group: 'green',
    text: 'A fresh, grassy green tea from Japan.',
    priceCzk: 189,
    stock: 12,
    ...fields,
  };
}

/** Makes a new empty temp folder. */
export async function tempDir(prefix = 'kb-test-'): Promise<string> {
  return fs.mkdtemp(path.join(os.tmpdir(), prefix));
}

/** Writes products.json and the photos to a new temp folder, and returns its path. */
export async function writeSampleSet(
  products: unknown[],
  photos: Record<string, Uint8Array> = {},
): Promise<string> {
  const dir = await tempDir('kb-samples-');
  await fs.writeFile(path.join(dir, 'products.json'), JSON.stringify({ products }, null, 2));
  await fs.mkdir(path.join(dir, 'photos'));
  for (const [name, bytes] of Object.entries(photos)) {
    await fs.writeFile(path.join(dir, 'photos', name), bytes);
  }
  return dir;
}

/** A new store on a new data file, loaded with the given sample set. */
export async function openTempStore(products: unknown[], photos: Record<string, Uint8Array> = {}) {
  const samplesDir = await writeSampleSet(products, photos);
  const dataDir = await tempDir('kb-data-');
  const dbPath = path.join(dataDir, 'kettlebird.db');
  const db = openDatabase(dbPath);
  migrate(db, { samplesDir });
  const store = createCatalogStore(db);
  const app = createApp({ store });
  async function cleanup(): Promise<void> {
    if (db.isOpen) db.close();
    await fs.rm(samplesDir, { recursive: true, force: true });
    await fs.rm(dataDir, { recursive: true, force: true });
  }
  return { db, store, app, dbPath, samplesDir, cleanup };
}
