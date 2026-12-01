import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import type { Db } from '../db/index.ts';
import { migrate, openDatabase } from '../db/index.ts';
import { systemClock } from '../lib/clock.ts';
import { createLog } from '../lib/log.ts';
import type { StoreSettings, StoreSettingsField, StoreSettingsInput } from './index.ts';
import { checkStoreSettings, countryCodeCount, isCountryCode, readStoreSettings, saveStoreSettings } from './index.ts';

const valid: StoreSettings = { currency: 'EUR', homeCountry: 'DE', locale: 'de-DE', timeZone: 'Europe/Berlin' };

// A fresh file never takes a backup, so one would be a bug.
async function migratedDb(): Promise<Db> {
  const db = openDatabase(':memory:');
  await migrate(db, {
    clock: systemClock,
    log: createLog({ clock: systemClock, write: () => {} }),
    takeBackup: () => Promise.reject(new Error('a fresh file takes no backup')),
  });
  return db;
}

function problemsFor(input: StoreSettingsInput) {
  const checked = checkStoreSettings(input);
  assert.equal(checked.ok, false, JSON.stringify(input));
  return checked.ok ? [] : checked.problems;
}

describe('checkStoreSettings', () => {
  test('story 1.2 AC 2: valid settings pass unchanged', () => {
    assert.deepEqual(checkStoreSettings(valid), { ok: true, settings: valid });
  });

  test('story 1.2 AC 2: values are normalised: currency and country upper case, the canonical locale, the canonical zone', () => {
    assert.deepEqual(
      checkStoreSettings({ currency: ' eur ', homeCountry: 'de', locale: 'de-de', timeZone: 'europe/berlin' }),
      { ok: true, settings: valid },
    );
    assert.deepEqual(
      checkStoreSettings({ currency: 'jpy', homeCountry: 'jp', locale: 'JA-jp', timeZone: 'asia/tokyo' }),
      { ok: true, settings: { currency: 'JPY', homeCountry: 'JP', locale: 'ja-JP', timeZone: 'Asia/Tokyo' } },
    );
    const others = checkStoreSettings({ currency: 'CZK', homeCountry: 'CZ', locale: 'es-419', timeZone: 'UTC' });
    assert.deepEqual(others, {
      ok: true,
      settings: { currency: 'CZK', homeCountry: 'CZ', locale: 'es-419', timeZone: 'UTC' },
    });
    const bare = checkStoreSettings({ ...valid, locale: 'en' });
    assert.equal(bare.ok && bare.settings.locale, 'en', 'a locale with no region is fine');
  });

  const refusals: [StoreSettingsField, string][] = [
    ['currency', 'XYZ'],
    ['currency', 'DEM'],
    ['currency', 'EURO'],
    ['currency', ''],
    ['currency', 'ßp'],
    ['homeCountry', 'ß'],
    ['homeCountry', 'ﬁ'],
    ['homeCountry', 'XX'],
    ['homeCountry', 'UK'],
    ['homeCountry', 'EU'],
    ['homeCountry', 'ZZ'],
    ['homeCountry', 'DEU'],
    ['locale', 'xx'],
    ['locale', 'en_US'],
    ['locale', 'de-XX'],
    ['locale', 'en-EU'],
    ['locale', ''],
    ['timeZone', 'Mars/Base'],
    ['timeZone', '+01:00'],
    ['timeZone', '-05:00'],
    ['timeZone', ''],
  ];
  for (const [field, value] of refusals) {
    test(`story 1.2 AC 2: ${field} ${JSON.stringify(value)} is refused, naming the value`, () => {
      const problems = problemsFor({ ...valid, [field]: value });
      assert.equal(problems.length, 1);
      assert.equal(problems[0]?.field, field);
      assert.equal(problems[0]?.value, value);
      assert.ok((problems[0]?.reason ?? '').length > 0);
    });
  }

  test('story 1.2 AC 2: a missing field is refused with a null value', () => {
    for (const field of ['currency', 'homeCountry', 'locale', 'timeZone'] as const) {
      const input: StoreSettingsInput = { ...valid };
      delete input[field];
      assert.deepEqual(problemsFor(input), [{ field, value: null, reason: 'required' }]);
    }
  });

  test('story 1.2 AC 2: every problem is reported at once, in field order, with the raw values', () => {
    const problems = problemsFor({ currency: 'xyz', homeCountry: 'uk', locale: 'en_US' });
    assert.deepEqual(
      problems.map(({ field, value }) => [field, value]),
      [
        ['currency', 'xyz'],
        ['homeCountry', 'uk'],
        ['locale', 'en_US'],
        ['timeZone', null],
      ],
    );
  });

  test('store: the embedded list holds the 249 ISO 3166-1 alpha-2 codes, upper case only', () => {
    assert.equal(countryCodeCount(), 249);
    for (const code of ['DE', 'JP', 'GB', 'US', 'CZ', 'AX', 'ZW']) assert.equal(isCountryCode(code), true, code);
    for (const code of ['de', 'UK', 'EU', 'ZZ', 'SU', 'XK', '']) assert.equal(isCountryCode(code), false, code);
  });
});

describe('store settings row', () => {
  test('story 1.2 AC 1: a migrated store has no settings', async () => {
    assert.equal(readStoreSettings(await migratedDb()), undefined);
  });

  test('story 1.2 AC 2: saved settings read back, and saving again replaces them', async () => {
    const db = await migratedDb();
    saveStoreSettings(db, valid);
    assert.deepEqual(readStoreSettings(db), valid);
    const yen: StoreSettings = { currency: 'JPY', homeCountry: 'JP', locale: 'ja-JP', timeZone: 'Asia/Tokyo' };
    saveStoreSettings(db, yen);
    assert.deepEqual(readStoreSettings(db), yen);
    assert.deepEqual({ ...db.prepare('SELECT COUNT(*) AS n FROM store_settings').get() }, { n: 1 });
  });

  test('store: the table refuses a second row and lower-case codes', async () => {
    const db = await migratedDb();
    saveStoreSettings(db, valid);
    assert.throws(
      () => db.prepare("INSERT INTO store_settings VALUES (2, 'EUR', 'DE', 'de-DE', 'Europe/Berlin')").run(),
      /CHECK constraint/,
    );
    assert.throws(() => saveStoreSettings(db, { ...valid, currency: 'eur' }), /CHECK constraint/);
    assert.throws(() => saveStoreSettings(db, { ...valid, homeCountry: 'de' }), /CHECK constraint/);
    assert.deepEqual(readStoreSettings(db), valid);
  });
});
