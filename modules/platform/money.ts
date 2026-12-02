// Money is integer minor units everywhere (arch: Consistency conventions).

/** Parse "12.90" or "12,90" into minor units. Returns null when not a valid non-negative amount. */
export function parseMoney(input: string): number | null {
  const s = input.trim().replace(",", ".");
  if (!/^\d+(\.\d{1,2})?$/.test(s)) return null;
  const [whole, frac = ""] = s.split(".");
  const cents = Number(whole) * 100 + Number(frac.padEnd(2, "0"));
  return Number.isSafeInteger(cents) ? cents : null;
}

export function formatMoney(cents: number, currency: string, locale = "en-GB"): string {
  return new Intl.NumberFormat(locale, { style: "currency", currency }).format(cents / 100);
}

/** Plain "12.90" for form inputs. */
export function plainMoney(cents: number): string {
  return (cents / 100).toFixed(2);
}
