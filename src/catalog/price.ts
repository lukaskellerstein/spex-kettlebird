// Price text in whole Czech korunas (FR-007, research R8).
// Own function, not Intl.NumberFormat: the spaces of Intl come from the ICU data
// in Node, and that data can change in a Node update.

/** No-break space: keeps "1 290 Kč" on one line on a narrow phone. */
const NBSP = String.fromCharCode(0xa0);

/** For example 189 → "189 Kč", 1290 → "1 290 Kč" (with no-break spaces). */
export function formatPrice(priceCzk: number): string {
  const digits = String(Math.trunc(Math.abs(priceCzk)));
  const groups: string[] = [];
  for (let end = digits.length; end > 0; end -= 3) {
    groups.unshift(digits.slice(Math.max(0, end - 3), end));
  }
  const sign = priceCzk < 0 ? '-' : '';
  return `${sign}${groups.join(NBSP)}${NBSP}Kč`;
}
