// `npm start`: open the data file (build it from the seed on the first start),
// listen, and stop cleanly on Ctrl+C. Run through bin/kettlebird.js.

import http from 'node:http';
import type { AddressInfo } from 'node:net';
import { displayPath, loadConfig, type Config } from './config.ts';
import { openOrCreate } from './db/open.ts';
import { createHandler } from './routes.ts';

const STOP_WAIT_MS = 5000;
const LOOPBACK_OR_ANY = new Set(['127.0.0.1', 'localhost', '::1', '0.0.0.0', '::']);

function storeAddress(config: Config, port: number): string {
  const host = LOOPBACK_OR_ANY.has(config.host) ? 'localhost' : config.host;
  return `http://${host.includes(':') ? `[${host}]` : host}:${port}`;
}

export async function main(): Promise<void> {
  const config = loadConfig();
  const { db, created } = openOrCreate(config.dbPath, config.seedDir);
  if (created) {
    console.log(`First start: made a new data file at ${displayPath(config.dbPath)} with the sample products.`);
  }

  const server = http.createServer(createHandler(db));

  server.on('error', (err: NodeJS.ErrnoException) => {
    db.close();
    if (err.code === 'EADDRINUSE') {
      console.error(
        `Port ${config.port} is already in use by another program.\n` +
          `Start the store on another port, for example: PORT=${config.port + 1} npm start`,
      );
    } else if (err.code === 'EACCES') {
      console.error(`The store may not use port ${config.port}. Pick a port above 1024 with PORT.`);
    } else if (err.code === 'EADDRNOTAVAIL') {
      console.error(`This computer has no network address ${config.host}. Check the HOST setting.`);
    } else {
      console.error('The store could not start:', err);
    }
    process.exit(1);
  });

  let stopping = false;
  const stop = () => {
    if (stopping) return;
    stopping = true;
    // Finish the requests in progress, but wait at most STOP_WAIT_MS.
    const force = setTimeout(() => server.closeAllConnections(), STOP_WAIT_MS);
    force.unref();
    server.close(() => {
      clearTimeout(force);
      db.close();
      console.log('Kettlebird stopped');
      process.exit(0);
    });
    server.closeIdleConnections();
  };
  process.on('SIGINT', stop);
  process.on('SIGTERM', stop);

  server.listen(config.port, config.host, () => {
    const { port } = server.address() as AddressInfo;
    console.log(`Kettlebird is open at ${storeAddress(config, port)}`);
    console.log('Press Ctrl+C to stop the store.');
  });
}
