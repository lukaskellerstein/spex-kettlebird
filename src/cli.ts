// node src/cli.ts <command>; in development: npm run cli -- <command>.

import { seedDevCatalog } from './catalog/index.ts';
import type { Db } from './db/index.ts';
import { migrate, openDatabase } from './db/index.ts';
import type { Clock } from './lib/clock.ts';
import { systemClock } from './lib/clock.ts';
import type { Log } from './lib/log.ts';
import { createLog } from './lib/log.ts';
import { loadSettings } from './settings.ts';

const knownCommands = ['seed:dev'];

function stackOf(error: unknown): string {
  return error instanceof Error ? (error.stack ?? error.name) : typeof error;
}

// Fills an empty development store with sample products; never in production.
function seedDev(clock: Clock, log: Log): number {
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

  let db: Db;
  try {
    db = openDatabase(settings.dataFile);
  } catch (error) {
    // The error code only: the message would repeat the DATA_FILE value.
    log.error('db.open_failed', { code: (error as NodeJS.ErrnoException).code ?? null });
    return 1;
  }
  try {
    migrate(db, { clock, log });
    const { added } = seedDevCatalog(db);
    log.info('seed.done', { added });
    return 0;
  } catch (error) {
    log.error('seed.failed', { stack: stackOf(error) });
    return 1;
  } finally {
    db.close();
  }
}

function main(args: readonly string[]): number {
  const clock = systemClock;
  const log = createLog({ clock });
  const command = args[0];
  if (command === 'seed:dev') return seedDev(clock, log);
  log.error('cli.unknown_command', { command: command ?? null, known: knownCommands });
  return 2;
}

process.exitCode = main(process.argv.slice(2));
