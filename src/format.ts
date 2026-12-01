// Money is always an integer number of minor units (cents). Never a float.

import type { Config } from './config.ts';

export interface Formatter {
  money(minor: number): string;
  /** Number of decimal places of the currency (2 for EUR, 0 for JPY). */
  digits: number;
  /** Turns "12.50" or "12,50" into 1250. Returns null if it is not a valid amount. */
  parseMoney(text: string): number | null;
  /** Minor units as an input value: 1250 -> "12.50". */
  moneyInput(minor: number): string;
  date(iso: string): string;
  dateTime(iso: string): string;
  countryName: string;
  /** "€" for EUR. */
  currencySymbol: string;
}

export function makeFormatter(config: Pick<Config, 'currency' | 'locale' | 'country' | 'timeZone'>): Formatter {
  const nf = new Intl.NumberFormat(config.locale, { style: 'currency', currency: config.currency });
  const digits = nf.resolvedOptions().maximumFractionDigits ?? 2;
  const factor = 10 ** digits;
  const df = new Intl.DateTimeFormat(config.locale, { dateStyle: 'medium', timeZone: config.timeZone });
  const dtf = new Intl.DateTimeFormat(config.locale, { dateStyle: 'medium', timeStyle: 'short', timeZone: config.timeZone });
  const countryName = new Intl.DisplayNames([config.locale], { type: 'region' }).of(config.country) ?? config.country;

  const currencySymbol = nf.formatToParts(0).find((p) => p.type === 'currency')?.value ?? config.currency;

  return {
    digits,
    countryName,
    currencySymbol,
    money: (minor) => nf.format(minor / factor),
    moneyInput: (minor) => (minor / factor).toFixed(digits),
    parseMoney(text) {
      const t = text.trim().replace(/\s/g, '').replace(',', '.');
      const re = digits > 0 ? new RegExp(`^\\d+(\\.\\d{1,${digits}})?$`) : /^\d+$/;
      if (!re.test(t)) return null;
      const [whole, frac = ''] = t.split('.');
      const value = Number(whole) * factor + Number(frac.padEnd(digits, '0') || 0);
      return Number.isSafeInteger(value) ? value : null;
    },
    date: (iso) => df.format(new Date(iso)),
    dateTime: (iso) => dtf.format(new Date(iso)),
  };
}

export function sizeLabel(grams: number): string {
  return grams > 0 ? `${grams} g` : '';
}

/** "Sencha" or "Sencha, 100 g". */
export function itemName(productName: string, grams: number): string {
  return grams > 0 ? `${productName}, ${grams} g` : productName;
}

export function orderNumber(id: number): string {
  return String(1000 + id);
}

export function slugify(text: string): string {
  const slug = text
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 60);
  return slug || 'item';
}
