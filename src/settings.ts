import type { Db } from "./db.ts";

export type ShippingSettings = {
  /** Flat price for one parcel. */
  rateCents: number;
  /** Orders with a subtotal at or above this ship free. null = never free. */
  freeFromCents: number | null;
};

export const DEFAULT_SHIPPING: ShippingSettings = { rateCents: 490, freeFromCents: 5000 };

function get(db: Db, key: string): string | null {
  const row = db.prepare("SELECT value FROM settings WHERE key = ?").get(key) as { value: string } | undefined;
  return row ? row.value : null;
}

function set(db: Db, key: string, value: string): void {
  db.prepare("INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value").run(
    key,
    value,
  );
}

export function getShipping(db: Db): ShippingSettings {
  const rate = get(db, "shipping_rate_cents");
  const free = get(db, "shipping_free_from_cents");
  return {
    rateCents: rate === null ? DEFAULT_SHIPPING.rateCents : Number(rate),
    freeFromCents: free === null ? DEFAULT_SHIPPING.freeFromCents : free === "" ? null : Number(free),
  };
}

export function setShipping(db: Db, s: ShippingSettings): void {
  set(db, "shipping_rate_cents", String(s.rateCents));
  set(db, "shipping_free_from_cents", s.freeFromCents === null ? "" : String(s.freeFromCents));
}

export function shippingFor(subtotalCents: number, s: ShippingSettings): number {
  if (subtotalCents <= 0) return 0;
  if (s.freeFromCents !== null && subtotalCents >= s.freeFromCents) return 0;
  return s.rateCents;
}
