// `npm start` runs this file. It opens the owners' data, serves the store,
// and stops cleanly on Ctrl+C.

import { serve } from '@hono/node-server';
import { createApp } from './app.ts';
import { readConfig } from './config.ts';
import type { Config } from './config.ts';
import { openStore } from './store.ts';
import type { Store } from './store.ts';

// The owners read this output, so errors are one plain line, not a stack trace.
function fail(message: string): never {
  console.error(message);
  process.exit(1);
}

let config: Config;
let store: Store;
try {
  config = readConfig(process.env);
  store = openStore({ dataDir: config.dataDir, seedDir: config.seedDir });
} catch (err) {
  fail((err as Error).message);
}

const { port, host } = config;
const app = createApp({ db: store.db, photosDir: store.photosDir, publicDir: config.publicDir });

const server = serve({ fetch: app.fetch, port, hostname: host }, () => {
  const shownHost = host === '127.0.0.1' ? 'localhost' : host;
  console.log(`Kettlebird runs at http://${shownHost}:${port}`);
  console.log('Press Ctrl+C to stop.');
});

server.on('error', (err: NodeJS.ErrnoException) => {
  store.close();
  if (err.code === 'EADDRINUSE') {
    fail(`Port ${port} is busy. Is the store already running? Stop it, or start it with PORT=${port + 1} npm start.`);
  }
  fail(err.message);
});

// Ctrl+C in a terminal reaches the store twice: once from the terminal, and
// once more from npm, which forwards it. So keep the handlers (not `once`),
// because a second signal with no handler kills the store mid-stop.
let stopping = false;
function stop(): void {
  if (stopping) return;
  stopping = true;
  server.close();
  store.close();
  console.log('\nKettlebird stopped.');
  process.exit(0);
}

process.on('SIGINT', stop);
process.on('SIGTERM', stop);
