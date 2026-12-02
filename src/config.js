// All settings come from environment variables (or a .env file next to package.json).
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

function loadDotenv() {
  const file = path.join(ROOT, '.env');
  if (!fs.existsSync(file)) return;
  for (const line of fs.readFileSync(file, 'utf8').split('\n')) {
    if (line.trim().startsWith('#')) continue;
    const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*?)\s*$/);
    if (!m) continue;
    const v = m[2].replace(/^(['"])(.*)\1$/, '$2');
    if (process.env[m[1]] === undefined) process.env[m[1]] = v;
  }
}
loadDotenv();

const env = process.env;
const int = (v, d) => (v === undefined || v === '' || Number.isNaN(Number(v)) ? d : Math.round(Number(v)));

export const config = {
  port: int(env.PORT, 3000),
  // Public address of the shop, used in emails and payment return links.
  baseUrl: (env.BASE_URL || `http://localhost:${int(env.PORT, 3000)}`).replace(/\/$/, ''),
  dataDir: path.resolve(ROOT, env.DATA_DIR || 'data'),
  shopName: env.SHOP_NAME || 'Kettlebird',
  currency: env.CURRENCY || 'EUR',
  locale: env.LOCALE || 'en',
  // We ship only inside one country.
  country: env.SHIP_COUNTRY || 'Germany',
  // Shipping: one flat price, free above a threshold (amounts in cents; 0 disables free shipping).
  shippingFlat: int(env.SHIPPING_FLAT_CENTS, 490),
  freeShippingFrom: int(env.FREE_SHIPPING_FROM_CENTS, 5000),
  // Payment: "mock" (test page, no money) or "stripe".
  paymentProvider: env.PAYMENT_PROVIDER || 'mock',
  stripeSecretKey: env.STRIPE_SECRET_KEY || '',
  stripeWebhookSecret: env.STRIPE_WEBHOOK_SECRET || '',
  // Unpaid orders give their stock back after this many minutes.
  reservationMinutes: int(env.RESERVATION_MINUTES, 60),
  // Email: SMTP_URL like smtp://user:pass@host:587 or smtps://user:pass@host:465.
  // Without it, emails are saved as files in data/outbox.
  smtpUrl: env.SMTP_URL || '',
  mailFrom: env.MAIL_FROM || 'Kettlebird <orders@localhost>',
  ownerEmail: env.OWNER_EMAIL || '',
  secureCookies: (env.BASE_URL || '').startsWith('https://'),
};
