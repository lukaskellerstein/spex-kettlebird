import http from 'node:http';
import { config } from './config.js';
import { defaultDbFile, openDb } from './db.js';
import { createApp } from './app.js';
import { checkConfig } from './payment.js';
import { expireStaleOrders } from './shop.js';

const problem = checkConfig();
if (problem) {
  console.error(`Configuration problem: ${problem}`);
  process.exit(1);
}

const db = openDb(defaultDbFile());
if (db.prepare('SELECT COUNT(*) AS n FROM admins').get().n === 0) {
  console.warn('No admin yet. Create one with:  npm run admin -- add you@example.com');
}
if (config.paymentProvider === 'mock') console.warn('Payments are in TEST mode (PAYMENT_PROVIDER=mock). No real money is taken.');

const sweep = () => { try { expireStaleOrders(db); } catch (e) { console.error('[sweep]', e.message); } };
sweep();
setInterval(sweep, 60 * 1000).unref();

const server = http.createServer(createApp(db));
server.requestTimeout = 30000;
server.listen(config.port, () => console.log(`${config.shopName} is running at ${config.baseUrl}  (back office: ${config.baseUrl}/admin)`));

for (const sig of ['SIGINT', 'SIGTERM']) {
  process.on(sig, () => server.close(() => { db.close(); process.exit(0); }));
}
