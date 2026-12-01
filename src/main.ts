// Starts and stops the store (contracts/operator.md, research R10, R12).
// Start-up order: settings, data file, first-start load, listen, "running".
// Every failure prints a plain-word message and ends with exit code 1.
import type { Server } from 'node:http';
import type { DatabaseSync } from 'node:sqlite';
import { serve } from '@hono/node-server';
import { type Config, readConfig } from './config.ts';
import { createCatalogStore } from './db/catalog-store.ts';
import { openDatabase } from './db/database.ts';
import { migrate } from './db/migrations.ts';
import {
  describeStartError,
  firstStart,
  running,
  stopped,
  unexpected,
  withDetails,
} from './messages.ts';
import { createApp } from './web/app.ts';

let db: DatabaseSync | undefined;
let stopping = false;

function closeDatabase(): void {
  if (db?.isOpen) db.close();
}

/** Prints the message and ends the process with exit code 1. */
function fail(message: string): never {
  console.error(message);
  closeDatabase();
  process.exit(1);
}

// A crash at any time gets the plain-word message too.
process.on('uncaughtException', (error) => fail(withDetails(unexpected(), error)));
process.on('unhandledRejection', (error) => fail(withDetails(unexpected(), error)));

function start(config: Config): void {
  db = openDatabase(config.dbPath);
  const { loadedSamples } = migrate(db, { samplesDir: config.samplesDir });
  const app = createApp({ store: createCatalogStore(db) });

  const server = serve({ fetch: app.fetch, hostname: config.host, port: config.port }, () => {
    if (loadedSamples !== null) console.log(firstStart(loadedSamples));
    console.log(running(config.url));
  }) as Server;

  // Listen errors (a busy port, a port this computer does not allow) come as an event.
  server.on('error', (error) => fail(describeStartError(error, config)));

  // Close the window: SIGHUP. Control-C: SIGINT. kill: SIGTERM.
  const stop = (): void => {
    if (stopping) return;
    stopping = true;
    server.close();
    server.closeAllConnections();
    closeDatabase();
    console.log(stopped());
    process.exit(0);
  };
  for (const signal of ['SIGINT', 'SIGTERM', 'SIGHUP'] as const) {
    process.on(signal, stop);
  }
}

let config: Config;
try {
  config = readConfig();
} catch (error) {
  fail(withDetails(unexpected(), error));
}

try {
  start(config);
} catch (error) {
  fail(describeStartError(error, config));
}
