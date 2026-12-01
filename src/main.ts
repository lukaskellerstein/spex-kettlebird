// Boot: settings → data file → file-mode warnings → backup and migrations →
// store settings → createApp → listen → jobs (AD-1, AD-5, AD-7, AD-15, AD-20,
// AD-22). SIGTERM: stop listening, finish in-flight requests, flush timing,
// stop jobs, close the data file.

import { createApp } from './app.ts';
import type { Db } from './db/index.ts';
import { migrate, openDatabase } from './db/index.ts';
import { systemClock } from './lib/clock.ts';
import { createLog, errorCodeFields } from './lib/log.ts';
import type { FileModeTarget } from './ops/index.ts';
import { backup, warnReadableByOthers } from './ops/index.ts';
import { envFileArgs, loadSettings } from './settings.ts';
import { readStoreSettings } from './store/index.ts';
import type { RunningServer } from './web/kernel/index.ts';
import { listen } from './web/kernel/index.ts';

function stackOf(error: unknown): string {
  return error instanceof Error ? (error.stack ?? error.name) : typeof error;
}

// Resolves with an exit code when boot fails, or undefined once the store listens.
async function main(): Promise<number | undefined> {
  const clock = systemClock;
  const log = createLog({ clock });

  const loaded = loadSettings();
  if (!loaded.ok) {
    for (const { key, reason } of loaded.problems) log.error('settings.invalid', { key, reason });
    return 1;
  }
  const { settings } = loaded;
  log.info('boot', { appEnv: settings.appEnv });

  let db: Db;
  try {
    db = openDatabase(settings.dataFile);
  } catch (error) {
    // Codes only: the message would repeat the DATA_FILE value.
    log.error('db.open_failed', errorCodeFields(error));
    return 1;
  }

  // Warnings only (AD-20): the store still starts.
  const fileTargets: FileModeTarget[] = [
    { what: 'DATA_FILE', path: settings.dataFile },
    { what: 'BACKUP_DIR', path: settings.backupDir },
    ...envFileArgs(process.execArgv).map((file): FileModeTarget => ({ what: 'settings file', path: file })),
  ];
  warnReadableByOthers(log, fileTargets);

  try {
    await migrate(db, { clock, log, takeBackup: () => backup(db, { dir: settings.backupDir, clock, log }) });
  } catch (error) {
    log.error('migration.failed', { stack: stackOf(error) });
    db.close();
    return 1;
  }

  // Fails closed until `init` has recorded the store's settings (AD-7).
  if (readStoreSettings(db) === undefined) {
    // `npm run cli` always runs as development; production names its settings file.
    log.error('store.settings_missing', {
      action: 'run npm run cli -- init --currency <code> --country <code> --locale <tag> --time-zone <zone>',
      productionAction:
        'run node --env-file=<settings file> src/cli.ts init --currency <code> --country <code> --locale <tag> --time-zone <zone>',
    });
    db.close();
    return 1;
  }

  const app = createApp({ db, clock, log, settings });

  let server: RunningServer;
  try {
    server = await listen(app.handler, { host: settings.host, port: settings.port });
  } catch (error) {
    log.error('server.listen_failed', { host: settings.host, port: settings.port, ...errorCodeFields(error) });
    db.close();
    return 1;
  }
  log.info('server.listening', { host: settings.host, port: server.port });
  app.jobs.start();

  let stopping = false;
  const stop = async (signal: NodeJS.Signals): Promise<void> => {
    if (stopping) return;
    stopping = true;
    log.info('server.stopping', { signal });
    await server.close({ graceMs: 10_000 });
    try {
      app.flushTiming();
    } catch (error) {
      // Codes only; shutdown goes on, and these counts are lost.
      log.error('timing.flush_failed', errorCodeFields(error));
    }
    await app.jobs.stop();
    db.close();
    log.info('server.stopped');
    process.exitCode = 0;
  };
  const onSignal = (signal: NodeJS.Signals): void => {
    stop(signal).catch((error: unknown) => {
      log.error('server.stop_failed', { stack: stackOf(error) });
      process.exitCode = 1;
    });
  };
  process.on('SIGTERM', onSignal);
  process.on('SIGINT', onSignal);
  return undefined;
}

const exitCode = await main();
if (exitCode !== undefined) process.exitCode = exitCode;
