// Starts the store: `npm start`.
import type { AddressInfo } from 'node:net';
import { dataFile, outboxDir, port } from './config.ts';
import { openDb } from './db.ts';
import { FakePayment } from './fake-payment.ts';
import { OutboxMailer } from './outbox-mailer.ts';
import { createApp } from './server.ts';
import { t } from './texts.ts';

const file = dataFile();
const db = openDb(file);
// For now, payment is an offline fake in test mode, and mail goes only into the outbox
// folder (spec 002, D1 and D2).
const server = createApp(db, { payment: new FakePayment(), mailer: new OutboxMailer(outboxDir()) });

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
