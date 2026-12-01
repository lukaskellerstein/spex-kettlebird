// Starts the store: web server, email sender, payment check, daily backup.

import http from 'node:http';
import { createHandler, createShop } from './app.ts';
import { dailyBackup } from './backup.ts';
import { ConfigError, loadConfig } from './config.ts';
import { Db } from './db.ts';
import { sweepPendingOrders } from './orders.ts';

let config;
try {
  config = loadConfig();
} catch (err) {
  if (err instanceof ConfigError) {
    console.error(err.message);
    process.exit(1);
  }
  throw err;
}

const db = new Db(config.dbPath);
const shop = createShop(config, db);
const server = http.createServer(createHandler(shop));

server.listen(config.port, () => {
  console.log(`${config.shopName} runs at ${config.baseUrl} (port ${config.port})`);
  console.log(`  data:     ${config.dbPath}`);
  console.log(`  payments: ${config.payments === 'stripe' ? 'Stripe' : 'TEST MODE (fake payments)'}`);
  console.log(`  emails:   ${config.smtpUrl ? 'SMTP' : 'printed to this log (SMTP_URL is empty)'}`);
});

shop.mailer.start(30_000);

// Orders that waited too long for payment: ask the provider, give stock back.
const sweeper = setInterval(() => void sweepPendingOrders(shop), 5 * 60_000);

// One backup a day. Checking every hour is enough.
function backup() {
  try {
    const file = dailyBackup(db, config!.backupDir, config!.backupKeep);
    if (file) console.log(`backup written: ${file}`);
  } catch (err) {
    console.error('backup failed:', err);
  }
}
backup();
const backups = setInterval(backup, 60 * 60_000);

let stopping = false;
async function stop(signal: string) {
  if (stopping) return;
  stopping = true;
  console.log(`${signal}: stopping`);
  clearInterval(sweeper);
  clearInterval(backups);
  server.close();
  server.closeIdleConnections();
  await shop.mailer.stop();
  db.close();
  process.exit(0);
}
process.on('SIGTERM', () => void stop('SIGTERM'));
process.on('SIGINT', () => void stop('SIGINT'));
