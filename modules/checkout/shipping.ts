/** One flat domestic rate set by the owners in config; optionally free above a basket value (decision 2026-12-02). */
export function shippingCents(subtotalCents: number): number {
  const flat = Number(process.env.SHIPPING_CENTS ?? 500);
  const freeFrom = process.env.FREE_SHIPPING_FROM_CENTS ? Number(process.env.FREE_SHIPPING_FROM_CENTS) : null;
  if (freeFrom !== null && Number.isFinite(freeFrom) && subtotalCents >= freeFrom) return 0;
  return Number.isInteger(flat) && flat >= 0 ? flat : 500;
}
