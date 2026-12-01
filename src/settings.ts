import type { DatabaseSync } from 'node:sqlite';

/** The start value of the flat shipping charge, in whole koruny (spec 002, D3). */
export const SHIPPING_START = 99;

/** Schema step 3: the settings of the store, in one row. The back office changes them (spec 004). */
export function createSettingsTable(db: DatabaseSync): void {
  db.exec(`
    CREATE TABLE settings (
      id INTEGER PRIMARY KEY CHECK (id = 1),
      shipping INTEGER NOT NULL CHECK (shipping >= 0)
    ) STRICT
  `);
  db.prepare('INSERT INTO settings (id, shipping) VALUES (1, ?)').run(SHIPPING_START);
}

/**
 * Schema step 5: the text of the terms page and of the privacy page. The owners write
 * them (spec 002, D6). An empty text means it is still missing.
 */
export function addLegalTexts(db: DatabaseSync): void {
  db.exec(`
    ALTER TABLE settings ADD COLUMN terms_text TEXT NOT NULL DEFAULT '';
    ALTER TABLE settings ADD COLUMN privacy_text TEXT NOT NULL DEFAULT '';
  `);
}

export function legalTexts(db: DatabaseSync): { terms: string; privacy: string } {
  const row = db.prepare('SELECT terms_text, privacy_text FROM settings WHERE id = 1').get();
  return { terms: String(row?.terms_text ?? ''), privacy: String(row?.privacy_text ?? '') };
}

/** The flat shipping charge for each order, in whole koruny. */
export function shippingCharge(db: DatabaseSync): number {
  return Number(db.prepare('SELECT shipping FROM settings WHERE id = 1').get()?.shipping ?? SHIPPING_START);
}
