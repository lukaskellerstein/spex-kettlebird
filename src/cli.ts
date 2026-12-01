// node src/cli.ts <command>; in development: npm run cli -- <command>.

import { parseArgs } from 'node:util';
import { seedDevCatalog } from './catalog/index.ts';
import type { Db } from './db/index.ts';
import { migrate, openDatabase } from './db/index.ts';
import type { Clock } from './lib/clock.ts';
import { systemClock } from './lib/clock.ts';
import type { Log } from './lib/log.ts';
import { createLog, errorCodeFields } from './lib/log.ts';
import { backup } from './ops/index.ts';
import type { Settings } from './settings.ts';
import { loadSettings } from './settings.ts';
import { checkStoreSettings, saveStoreSettings } from './store/index.ts';

const knownCommands = ['init', 'seed:dev'];

const initUsage = 'init --currency <code> --country <code> --locale <tag> --time-zone <zone>';

function stackOf(error: unknown): string {
  return error instanceof Error ? (error.stack ?? error.name) : typeof error;
}

// Opens and migrates the data file (with the same backup and newer-file
// refusal as boot), runs `work`, and closes it. Logs `<event>.failed` on a throw.
async function withMigratedDb(
  clock: Clock,
  log: Log,
  settings: Settings,
  event: string,
  work: (db: Db) => void,
): Promise<number> {
  let db: Db;
  try {
    db = openDatabase(settings.dataFile);
  } catch (error) {
    // Codes only: the message would repeat the DATA_FILE value.
    log.error('db.open_failed', errorCodeFields(error));
    return 1;
  }
  try {
    await migrate(db, { clock, log, takeBackup: () => backup(db, { dir: settings.backupDir, clock, log }) });
    work(db);
    return 0;
  } catch (error) {
    log.error(`${event}.failed`, { stack: stackOf(error) });
    return 1;
  } finally {
    db.close();
  }
}

// Records the store's currency, home country, locale and time zone (AD-7).
// Allowed in every APP_ENV: production is set up with it. A bad value is
// refused before the data file is opened, so nothing is recorded.
function init(args: readonly string[], clock: Clock, log: Log): Promise<number> | number {
  const loaded = loadSettings();
  if (!loaded.ok) {
    for (const { key, reason } of loaded.problems) log.error('settings.invalid', { key, reason });
    return 1;
  }
  const { settings } = loaded;

  let values: { currency?: string; country?: string; locale?: string; 'time-zone'?: string };
  try {
    ({ values } = parseArgs({
      args: [...args],
      strict: true,
      allowPositionals: false,
      options: {
        currency: { type: 'string' },
        country: { type: 'string' },
        locale: { type: 'string' },
        'time-zone': { type: 'string' },
      },
    }));
  } catch (error) {
    log.error('cli.usage', {
      command: 'init',
      reason: error instanceof Error ? error.message : 'bad arguments',
      usage: initUsage,
    });
    return 2;
  }

  const checked = checkStoreSettings({
    currency: values.currency,
    homeCountry: values.country,
    locale: values.locale,
    timeZone: values['time-zone'],
  });
  if (!checked.ok) {
    for (const { field, value, reason } of checked.problems) log.error('init.invalid', { field, value, reason });
    return 1;
  }

  const store = checked.settings;
  return withMigratedDb(clock, log, settings, 'init', (db) => {
    saveStoreSettings(db, store);
    log.info('init.done', { ...store });
  });
}

// Fills a development store with sample products, their text and photos;
// never in production.
function seedDev(clock: Clock, log: Log): Promise<number> | number {
  const loaded = loadSettings();
  if (!loaded.ok) {
    for (const { key, reason } of loaded.problems) log.error('settings.invalid', { key, reason });
    return 1;
  }
  const { settings } = loaded;
  if (settings.appEnv === 'production') {
    log.error('cli.refused', { command: 'seed:dev', reason: 'not allowed in production' });
    return 1;
  }
  return withMigratedDb(clock, log, settings, 'seed', (db) => {
    const { added, filled } = seedDevCatalog(db);
    log.info('seed.done', { added, filled });
  });
}

async function main(args: readonly string[]): Promise<number> {
  const clock = systemClock;
  const log = createLog({ clock });
  const [command, ...rest] = args;
  if (command === 'init') return init(rest, clock, log);
  if (command === 'seed:dev') return seedDev(clock, log);
  log.error('cli.unknown_command', { command: command ?? null, known: knownCommands });
  return 2;
}

process.exitCode = await main(process.argv.slice(2));
