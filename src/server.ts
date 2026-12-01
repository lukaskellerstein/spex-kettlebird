import { createServer } from 'node:http';
import { createApp } from './app.ts';
import { loadConfig, PATHS } from './config.ts';
import { migrate, openDatabase } from './db.ts';
import { seedCatalog } from './seed.ts';

// Start the store: `npm start`. Stop it: Ctrl+C.

const config = loadConfig();
const db = openDatabase(config.databasePath);

const { from, to } = migrate(db, PATHS.migrations);
if (from === 0) {
  const count = seedCatalog(db, PATHS.seed);
  console.log(`New database at ${config.databasePath}, with ${count} sample products.`);
} else if (from !== to) {
  console.log(`Database updated from schema ${from} to ${to}.`);
}

const server = createServer(createApp({ db, publicDir: PATHS.public }));

server.on('error', (error: NodeJS.ErrnoException) => {
  if (error.code === 'EADDRINUSE') {
    console.error(
      `Port ${config.port} is busy. Another program uses it, or the store already runs.\n` +
        `Stop the other program, or start the store on another port: PORT=3001 npm start`,
    );
  } else {
    console.error(error);
  }
  db.close();
  process.exit(1);
});

server.listen(config.port, config.host, () => {
  const address = server.address();
  const port = typeof address === 'object' && address ? address.port : config.port;
  const host = config.host === '127.0.0.1' ? 'localhost' : config.host;
  console.log(`Kettlebird is open at http://${host}:${port}  (Ctrl+C stops it)`);
});

let stopping = false;
function stop(): void {
  if (stopping) return;
  stopping = true;
  console.log('Kettlebird is closing.');
  server.close(() => {
    db.close();
    process.exit(0);
  });
  server.closeAllConnections();
}
process.on('SIGINT', stop);
process.on('SIGTERM', stop);
