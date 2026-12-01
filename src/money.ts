// Prices live in the smallest unit of the currency (for CZK: haléře, 1 Kč = 100
// haléřů), as whole numbers. The store sells in whole crowns only, so a price
// text is digits only, and a stored price never has a haléř remainder.

const MINOR_PER_MAJOR = 100;
const WHOLE_UNITS = /^\d{1,9}$/;

/** Turns a price text of whole crowns, such as "189", into haléře (18900). */
export function parsePrice(text: string): number {
  if (typeof text !== 'string' || !WHOLE_UNITS.test(text)) {
    throw new Error(`"${String(text)}" is not a whole number of crowns, for example "189"`);
  }
  return Number(text) * MINOR_PER_MAJOR;
}

const formatters = new Map<string, Intl.NumberFormat>();

/** Formats a price in haléře for the page, for example 18900 → "189 Kč". */
export function formatPrice(minor: number, currency: string, locale: string): string {
  if (!Number.isSafeInteger(minor) || minor < 0) {
    throw new Error(`price ${minor} is not a whole, positive number of the smallest unit`);
  }
  if (minor % MINOR_PER_MAJOR !== 0) {
    throw new Error(`price ${minor} has a remainder below one whole unit; the store sells in whole units`);
  }
  const key = `${locale}|${currency}`;
  let formatter = formatters.get(key);
  if (!formatter) {
    formatter = new Intl.NumberFormat(locale, {
      style: 'currency',
      currency,
      minimumFractionDigits: 0,
      maximumFractionDigits: 0,
    });
    formatters.set(key, formatter);
  }
  return formatter.format(minor / MINOR_PER_MAJOR);
}
