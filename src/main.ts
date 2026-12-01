// Starts the store: `npm start`.
import type { AddressInfo } from 'node:net';
import { dataFile, port } from './config.ts';
import { openDb } from './db.ts';
import { createApp } from './server.ts';
import { t } from './texts.ts';

const file = dataFile();
const db = openDb(file);
const server = createApp(db);

server.listen(port(), () => {
  const { port: actual } = server.address() as AddressInfo;
  console.log(t.dataFile(file));
  console.log(t.running(`http://localhost:${actual}/`));
});

function stop(): void {
  server.close(() => {
    db.close();
    process.exit(0);
  });
  server.closeAllConnections();
}
process.on('SIGINT', stop);
process.on('SIGTERM', stop);
