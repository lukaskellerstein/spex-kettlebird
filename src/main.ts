// Starts the store: `npm start`.
import type { AddressInfo } from 'node:net';
import { dataFile, port } from './config.ts';
import { openDb } from './db.ts';
import { FakePayment } from './fake-payment.ts';
import { createApp } from './server.ts';
import { t } from './texts.ts';

const file = dataFile();
const db = openDb(file);
// The only payment provider for now: an offline fake in test mode (spec 002, D1).
const server = createApp(db, { payment: new FakePayment() });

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
