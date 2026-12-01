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

/** The start value of the free-shipping limit, in whole koruny (spec 002, D20). */
export const FREE_SHIPPING_START = 1000;

/**
 * Schema step 12: the free-shipping limit. NULL means no free shipping (spec 002, D20).
 * ADD COLUMN gives the row of a running store the start value at once (spec 002, D22).
 */
export function addFreeShippingLimit(db: DatabaseSync): void {
  db.exec(`
    ALTER TABLE settings ADD COLUMN free_shipping_over INTEGER
      DEFAULT ${FREE_SHIPPING_START} CHECK (free_shipping_over IS NULL OR free_shipping_over >= 0)
  `);
}

/**
 * The shipping charge, and the subtotal above which shipping is free. `freeOver` null:
 * shipping is never free.
 */
export type ShippingRule = { charge: number; freeOver: number | null };

export function shippingRule(db: DatabaseSync): ShippingRule {
  const row = db.prepare('SELECT shipping, free_shipping_over FROM settings WHERE id = 1').get();
  const over = row?.free_shipping_over;
  return {
    charge: Number(row?.shipping ?? SHIPPING_START),
    freeOver: over === null || over === undefined ? null : Number(over),
  };
}

/**
 * The sender address of the mails, until the owners set their own (spec 002, D12). The
 * ".invalid" domain can reach nobody.
 */
export const MAIL_ADDRESS_START = 'obchod@kettlebird.invalid';

/** Schema step 11: the sender address of the mails. The back office changes it (spec 004, A4). */
export function addMailAddress(db: DatabaseSync): void {
  db.exec(`ALTER TABLE settings ADD COLUMN mail_from TEXT NOT NULL DEFAULT '${MAIL_ADDRESS_START}'`);
}

/** The sender address of the mails, for example "obchod@kettlebird.cz". */
export function mailAddress(db: DatabaseSync): string {
  return String(db.prepare('SELECT mail_from FROM settings WHERE id = 1').get()?.mail_from ?? MAIL_ADDRESS_START);
}

/**
 * Every setting that the owners change on the settings page. `freeOver` null: shipping is
 * never free.
 */
export type StoreSettings = { shipping: number; freeOver: number | null; terms: string; privacy: string; mailFrom: string };

export function storeSettings(db: DatabaseSync): StoreSettings {
  return { shipping: shippingCharge(db), freeOver: shippingRule(db).freeOver, ...legalTexts(db), mailFrom: mailAddress(db) };
}

/** Saves all settings at once. Basket, checkout, the legal pages and the next mail read them anew. */
export function saveSettings(db: DatabaseSync, s: StoreSettings): void {
  db.prepare(
    'UPDATE settings SET shipping = ?, free_shipping_over = ?, terms_text = ?, privacy_text = ?, mail_from = ? WHERE id = 1',
  ).run(s.shipping, s.freeOver, s.terms, s.privacy, s.mailFrom);
}
