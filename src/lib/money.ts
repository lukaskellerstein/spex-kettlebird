// Money is always an integer number of minor units (cents).
// We assume a currency with 2 decimals (EUR, CZK, and most others).

export type MoneyFormat = { currency: string; locale: string };

export function formatMoney(cents: number, fmt: MoneyFormat): string {
  return new Intl.NumberFormat(fmt.locale, { style: "currency", currency: fmt.currency }).format(cents / 100);
}

/** "12.50", "12,50", "12" -> 1250. Returns null for anything else. */
export function parseMoney(input: string): number | null {
  const s = input.trim().replace(/\s/g, "").replace(",", ".");
  if (!/^\d{1,7}(\.\d{1,2})?$/.test(s)) return null;
  const [whole, frac = ""] = s.split(".");
  return Number(whole) * 100 + Number(frac.padEnd(2, "0"));
}

/** 1250 -> "12.50", for form inputs. */
export function centsToInput(cents: number): string {
  return (cents / 100).toFixed(2);
}
