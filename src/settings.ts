import type { Db } from "./db.ts";

export type ShippingSettings = {
  /** Flat price for one parcel. */
  rateCents: number;
  /** Orders with a subtotal at or above this ship free. null = never free. */
  freeFromCents: number | null;
};

/** A new store: 99 Kč for one parcel, free from 1 000 Kč (the owners' rule since 2026-12-01). */
export const DEFAULT_SHIPPING: ShippingSettings = { rateCents: 9900, freeFromCents: 100000 };

export function getSetting(db: Db, key: string): string | null {
  const row = db.prepare("SELECT value FROM settings WHERE key = ?").get(key) as { value: string } | undefined;
  return row ? row.value : null;
}

export function setSetting(db: Db, key: string, value: string): void {
  db.prepare("INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value").run(
    key,
    value,
  );
}

export function getShipping(db: Db): ShippingSettings {
  const rate = getSetting(db, "shipping_rate_cents");
  const free = getSetting(db, "shipping_free_from_cents");
  return {
    rateCents: rate === null ? DEFAULT_SHIPPING.rateCents : Number(rate),
    freeFromCents: free === null ? DEFAULT_SHIPPING.freeFromCents : free === "" ? null : Number(free),
  };
}

export function setShipping(db: Db, s: ShippingSettings): void {
  setSetting(db, "shipping_rate_cents", String(s.rateCents));
  setSetting(db, "shipping_free_from_cents", s.freeFromCents === null ? "" : String(s.freeFromCents));
}

export function shippingFor(subtotalCents: number, s: ShippingSettings): number {
  if (subtotalCents <= 0) return 0;
  if (s.freeFromCents !== null && subtotalCents >= s.freeFromCents) return 0;
  return s.rateCents;
}
