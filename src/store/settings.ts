// The store's currency, home country, locale and time zone (AD-7): one row in
// store_settings, written by `init`. Choosing other values changes no code.

import type { Db } from '../db/index.ts';
import { isCountryCode } from './countries.ts';

export type StoreSettings = {
  // ISO 4217, upper case, for example EUR.
  currency: string;
  // ISO 3166-1 alpha-2, upper case, for example DE.
  homeCountry: string;
  // A canonical BCP 47 tag, for example de-DE.
  locale: string;
  // An IANA time zone name, for example Europe/Berlin.
  timeZone: string;
};

export type StoreSettingsField = keyof StoreSettings;

export type StoreSettingsInput = { [field in StoreSettingsField]?: string | undefined };

// `value` is the raw input, or null when it was not given.
export type StoreSettingsProblem = {
  field: StoreSettingsField;
  value: string | null;
  reason: string;
};

export type StoreSettingsCheck =
  | { ok: true; settings: StoreSettings }
  | { ok: false; problems: StoreSettingsProblem[] };

type FieldCheck = { ok: true; value: string } | { ok: false; reason: string };

// The letters are checked before upper-casing, which maps some non-ASCII
// letters to ASCII codes ('ß' → 'SS', 'ﬁ' → 'FI').
function checkCurrency(raw: string): FieldCheck {
  const trimmed = raw.trim();
  const code = trimmed.toUpperCase();
  if (!/^[A-Za-z]{3}$/.test(trimmed) || !Intl.supportedValuesOf('currency').includes(code)) {
    return { ok: false, reason: 'not a current ISO 4217 currency code' };
  }
  return { ok: true, value: code };
}

function checkCountry(raw: string): FieldCheck {
  const trimmed = raw.trim();
  const code = trimmed.toUpperCase();
  if (!/^[A-Za-z]{2}$/.test(trimmed) || !isCountryCode(code)) {
    return { ok: false, reason: 'not an ISO 3166-1 alpha-2 country code' };
  }
  return { ok: true, value: code };
}

function checkLocale(raw: string): FieldCheck {
  let canonical: string | undefined;
  try {
    canonical = Intl.getCanonicalLocales(raw.trim())[0];
  } catch {
    return { ok: false, reason: 'not a well-formed BCP 47 language tag' };
  }
  if (canonical === undefined) return { ok: false, reason: 'not a well-formed BCP 47 language tag' };
  if (Intl.NumberFormat.supportedLocalesOf([canonical]).length === 0) {
    return { ok: false, reason: 'no number format exists for this language' };
  }
  const { region } = new Intl.Locale(canonical);
  if (region !== undefined && !isCountryCode(region) && !/^\d{3}$/.test(region)) {
    return { ok: false, reason: 'its region is not an ISO 3166-1 alpha-2 country code or a UN M49 area' };
  }
  return { ok: true, value: canonical };
}

function checkTimeZone(raw: string): FieldCheck {
  const zone = raw.trim();
  if (zone === '') return { ok: false, reason: 'not an IANA time zone name' };
  if (zone.startsWith('+') || zone.startsWith('-')) {
    return { ok: false, reason: 'a UTC offset, not an IANA time zone name' };
  }
  try {
    return { ok: true, value: new Intl.DateTimeFormat('en', { timeZone: zone }).resolvedOptions().timeZone };
  } catch {
    return { ok: false, reason: 'not an IANA time zone name' };
  }
}

const fieldChecks: readonly [StoreSettingsField, (raw: string) => FieldCheck][] = [
  ['currency', checkCurrency],
  ['homeCountry', checkCountry],
  ['locale', checkLocale],
  ['timeZone', checkTimeZone],
];

// Normalises the four settings, or reports every problem at once.
export function checkStoreSettings(input: StoreSettingsInput): StoreSettingsCheck {
  const settings: StoreSettings = { currency: '', homeCountry: '', locale: '', timeZone: '' };
  const problems: StoreSettingsProblem[] = [];
  for (const [field, check] of fieldChecks) {
    const raw = input[field];
    if (raw === undefined) {
      problems.push({ field, value: null, reason: 'required' });
      continue;
    }
    const checked = check(raw);
    if (checked.ok) settings[field] = checked.value;
    else problems.push({ field, value: raw, reason: checked.reason });
  }
  return problems.length > 0 ? { ok: false, problems } : { ok: true, settings };
}

type StoreSettingsRow = { currency: string; home_country: string; locale: string; time_zone: string };

// The recorded settings, or undefined when `init` has never run.
export function readStoreSettings(db: Db): StoreSettings | undefined {
  const row = db
    .prepare('SELECT currency, home_country, locale, time_zone FROM store_settings WHERE id = 1')
    .get() as StoreSettingsRow | undefined;
  if (row === undefined) return undefined;
  return { currency: row.currency, homeCountry: row.home_country, locale: row.locale, timeZone: row.time_zone };
}

// Records settings that checkStoreSettings returned, replacing any earlier ones.
export function saveStoreSettings(db: Db, { currency, homeCountry, locale, timeZone }: StoreSettings): void {
  db.prepare(
    `INSERT INTO store_settings (id, currency, home_country, locale, time_zone) VALUES (1, ?, ?, ?, ?)
     ON CONFLICT (id) DO UPDATE SET
       currency = excluded.currency,
       home_country = excluded.home_country,
       locale = excluded.locale,
       time_zone = excluded.time_zone`,
  ).run(currency, homeCountry, locale, timeZone);
}
