import { store } from './config.ts';

/**
 * Formats whole hundredths as a price, for example 18900 → "189 Kč" and
 * 18950 → "189,50 Kč". A whole price shows no decimals.
 */
export function priceFormatter(
  currency: string = store.currency,
  locale: string = store.locale,
): (hundredths: number) => string {
  const format = new Intl.NumberFormat(locale, {
    style: 'currency',
    currency,
    trailingZeroDisplay: 'stripIfInteger',
  });
  return (hundredths) => {
    if (!Number.isInteger(hundredths)) {
      throw new Error(`A price must be whole hundredths, not ${hundredths}.`);
    }
    return format.format(hundredths / 100);
  };
}

export const formatPrice = priceFormatter();
