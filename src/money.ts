/**
 * Writes a price for people. The price comes in the smallest unit of the
 * currency: 18900 haléřů in CZK becomes "189 Kč", and 18950 becomes "189,50 Kč".
 * A whole amount gets no decimals. The number of decimals comes from the
 * currency, so JPY 1250 is "¥1,250".
 */
export function formatPrice(minorUnits: number, currency: string, locale: string): string {
  const format = new Intl.NumberFormat(locale, {
    style: 'currency',
    currency,
    trailingZeroDisplay: 'stripIfInteger',
  });
  const decimals = format.resolvedOptions().maximumFractionDigits ?? 2;
  return format.format(minorUnits / 10 ** decimals);
}
