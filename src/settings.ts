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

/** The flat shipping charge for each order, in whole koruny. */
export function shippingCharge(db: DatabaseSync): number {
  return Number(db.prepare('SELECT shipping FROM settings WHERE id = 1').get()?.shipping ?? SHIPPING_START);
}
