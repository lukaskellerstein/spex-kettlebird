import http from 'node:http';
import { createApp } from './app.ts';
import { databasePath, paths, serverAddress } from './config.ts';
import { openDatabase, prepareDatabase } from './db.ts';
import { insertProducts, loadSeed } from './seed.ts';

const file = databasePath();
const { host, port } = serverAddress();

const db = openDatabase(file);
const created = prepareDatabase(db, (db) => insertProducts(db, loadSeed(paths.seed)));
if (created) console.log(`New store data in ${file}, filled with the sample teas.`);

const server = http.createServer(createApp(db));

server.on('error', (error: NodeJS.ErrnoException) => {
  if (error.code === 'EADDRINUSE') {
    console.error(`Port ${port} is in use. Is the store already running?`);
    console.error(`To use another port, start it with: PORT=${port + 1} npm start`);
  } else {
    console.error(error);
  }
  db.close();
  process.exit(1);
});

server.listen(port, host, () => {
  const address = server.address();
  const shown = host === '127.0.0.1' || host === '::1' ? 'localhost' : host;
  const actualPort = typeof address === 'object' && address ? address.port : port;
  console.log(`Kettlebird runs on http://${shown}:${actualPort}`);
  console.log(`Data file: ${file}`);
  console.log('Press Ctrl+C to stop.');
});

function stop(): void {
  console.log('Stopping the store…');
  server.close(() => {
    db.close();
    process.exit(0);
  });
  server.closeAllConnections();
}

process.once('SIGINT', stop);
process.once('SIGTERM', stop);
