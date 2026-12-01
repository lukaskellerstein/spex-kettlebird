// Boot: settings → data file + migrations → createApp → listen (AD-1, AD-5, AD-20).

import { createApp } from './app.ts';
import type { Db } from './db/index.ts';
import { migrate, openDatabase } from './db/index.ts';
import { systemClock } from './lib/clock.ts';
import { createLog } from './lib/log.ts';
import { loadSettings } from './settings.ts';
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
    // The error code only: the message would repeat the DATA_FILE value.
    log.error('db.open_failed', { code: (error as NodeJS.ErrnoException).code ?? null });
    return 1;
  }

  try {
    migrate(db, { clock, log });
  } catch (error) {
    log.error('migration.failed', { stack: stackOf(error) });
    db.close();
    return 1;
  }

  const app = createApp({ db, clock, log, settings });

  let server: RunningServer;
  try {
    server = await listen(app.handler, { host: settings.host, port: settings.port });
  } catch (error) {
    const code = (error as NodeJS.ErrnoException).code ?? null;
    log.error('server.listen_failed', { host: settings.host, port: settings.port, code });
    db.close();
    return 1;
  }
  log.info('server.listening', { host: settings.host, port: server.port });

  let stopping = false;
  const stop = (signal: NodeJS.Signals): void => {
    if (stopping) return;
    stopping = true;
    log.info('server.stopping', { signal });
    server
      .close({ graceMs: 10_000 })
      .then(() => {
        db.close();
        log.info('server.stopped');
        process.exitCode = 0;
      })
      .catch((error: unknown) => {
        log.error('server.stop_failed', { stack: stackOf(error) });
        process.exitCode = 1;
      });
  };
  process.on('SIGTERM', stop);
  process.on('SIGINT', stop);
  return undefined;
}

const exitCode = await main();
if (exitCode !== undefined) process.exitCode = exitCode;
