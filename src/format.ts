/** Money is stored as integer haléře: 1 CZK = 100 haléřů. */

const wholeCzk = new Intl.NumberFormat('cs-CZ', {
  style: 'currency',
  currency: 'CZK',
  minimumFractionDigits: 0,
  maximumFractionDigits: 0,
});
const fractionCzk = new Intl.NumberFormat('cs-CZ', {
  style: 'currency',
  currency: 'CZK',
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
});

/** 129000 → "1 290 Kč", 12950 → "129,50 Kč" */
export function formatCzk(halere: number): string {
  const formatter = halere % 100 === 0 ? wholeCzk : fractionCzk;
  return formatter.format(halere / 100);
}

/** Admin input → haléře. Accepts "129", "129,50", "129.5", "1 290", "1 290 Kč". */
export function parseCzk(input: string): number | null {
  const cleaned = input
    .replace(/kč/i, '')
    .replace(/[\s  ]/g, '')
    .replace(',', '.');
  if (!/^\d{1,7}(\.\d{1,2})?$/.test(cleaned)) return null;
  const [whole, frac = ''] = cleaned.split('.');
  return Number(whole) * 100 + Number(frac.padEnd(2, '0'));
}

/** Price for an admin input field: 12950 → "129,50", 12900 → "129". */
export function czkInputValue(halere: number): string {
  if (halere % 100 === 0) return String(halere / 100);
  return (halere / 100).toFixed(2).replace('.', ',');
}

const dateTime = new Intl.DateTimeFormat('cs-CZ', {
  timeZone: 'Europe/Prague',
  day: 'numeric',
  month: 'numeric',
  year: 'numeric',
  hour: '2-digit',
  minute: '2-digit',
});

/** ISO timestamp → "1. 12. 2026 22:15" in Prague time. */
export function formatDateTime(iso: string): string {
  return dateTime.format(new Date(iso));
}

export function sizeLabel(sizeGrams: number | null): string {
  return sizeGrams === null ? '' : `${sizeGrams} g`;
}

/** "Sencha" + 100 → "Sencha, 100 g"; teapots have no size. */
export function itemLabel(productName: string, sizeGrams: number | null): string {
  return sizeGrams === null ? productName : `${productName}, ${sizeGrams} g`;
}
