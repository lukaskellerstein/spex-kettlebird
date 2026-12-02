import { mkdirSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { randomBytes } from 'node:crypto';
import { openDb, getSetting, setSetting } from './db.js';
import { createApp } from './app.js';
import { stripeProvider, fakeProvider } from './payments.js';
import { makeSender } from './mailer.js';
import { expirePending } from './orders.js';

const env = process.env;
const port = Number(env.PORT ?? 3000);
const config = {
  shopName: env.SHOP_NAME ?? 'Kettlebird',
  currency: (env.CURRENCY ?? 'EUR').toUpperCase(),
  country: env.COUNTRY ?? 'our country',
  baseUrl: (env.BASE_URL ?? `http://localhost:${port}`).replace(/\/$/, ''),
  users: env.ADMIN_USERS ?? '',
  uploadDir: resolve(env.UPLOAD_DIR ?? 'data/uploads'),
};

if (!config.users.includes(':')) {
  console.error('\nADMIN_USERS is not set. Add a line like this to the .env file:\n  ADMIN_USERS=anna:a-long-password,tom:another-long-password\n');
  process.exit(1);
}

const dbPath = resolve(env.DATABASE_PATH ?? 'data/kettlebird.db');
mkdirSync(dirname(dbPath), { recursive: true });
const db = openDb(dbPath);

let sessionKey = getSetting(db, 'session_key');
if (!sessionKey) { sessionKey = randomBytes(32).toString('hex'); setSetting(db, 'session_key', sessionKey); }
config.sessionKey = sessionKey;

const live = !!env.STRIPE_SECRET_KEY;
if (live && !env.STRIPE_WEBHOOK_SECRET) { console.error('STRIPE_WEBHOOK_SECRET is missing (see README).'); process.exit(1); }
const provider = live
  ? stripeProvider({ secretKey: env.STRIPE_SECRET_KEY, webhookSecret: env.STRIPE_WEBHOOK_SECRET, currency: config.currency })
  : fakeProvider();
const send = makeSender({ resendKey: env.RESEND_API_KEY, from: env.MAIL_FROM ?? 'Kettlebird <orders@example.com>' });

const app = createApp({ db, provider, send, config });
setInterval(() => { try { expirePending(db); } catch (e) { console.error(e); } }, 5 * 60 * 1000).unref();
app.listen(port);
console.log(`${config.shopName} is running at ${config.baseUrl}  (payments: ${live ? 'LIVE Stripe' : 'TEST mode, no real money'}; email: ${env.RESEND_API_KEY ? 'Resend' : 'printed here only'})`);
