// Money is an integer count of the currency's minor unit (AD-7). Every price the
// store shows is formatted here, with the store's currency and locale.

export type MoneySettings = {
  currency: string;
  locale: string;
};

// Formats an amount in minor units, for example 1250 → "12,50 €" in de-DE.
export type MoneyFormat = (minor: number) => string;

// Throws a RangeError unless `minor` is a non-negative safe integer.
export function checkMinor(minor: number): number {
  if (!Number.isSafeInteger(minor) || minor < 0) {
    throw new RangeError(`an amount in minor units must be a non-negative safe integer, got ${String(minor)}`);
  }
  return minor;
}

// The amount as a decimal string, built from the integer's digits and never by
// float division: (1250, 2) → "12.50", (5, 2) → "0.05", (1250, 0) → "1250".
function decimalString(minor: number, digits: number): string {
  const text = String(minor);
  if (digits === 0) return text;
  const padded = text.padStart(digits + 1, '0');
  return `${padded.slice(0, -digits)}.${padded.slice(-digits)}`;
}

// Builds one formatter for the store's currency and locale. Make one per request;
// the module keeps no cache.
export function createMoneyFormat({ currency, locale }: MoneySettings): MoneyFormat {
  const format = new Intl.NumberFormat(locale, { style: 'currency', currency });
  const digits = format.resolvedOptions().maximumFractionDigits;
  if (digits === undefined || !Number.isInteger(digits) || digits < 0) {
    throw new Error(`no fraction digits for currency ${currency}`);
  }
  return (minor) => format.format(decimalString(checkMinor(minor), digits) as Intl.StringNumericLiteral);
}
