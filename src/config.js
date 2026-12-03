import { readFileSync, existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

if (existsSync(path.join(ROOT, '.env'))) {
  for (const line of readFileSync(path.join(ROOT, '.env'), 'utf8').split('\n')) {
    const m = line.match(/^\s*([A-Z_]+)\s*=\s*(.*?)\s*$/);
    if (m && !line.trim().startsWith('#') && process.env[m[1]] === undefined) process.env[m[1]] = m[2];
  }
}
const e = (k, d) => process.env[k] ?? d;

export const config = {
  port: Number(e('PORT', 3000)),
  baseUrl: e('BASE_URL', `http://localhost:${e('PORT', 3000)}`),
  storeName: e('STORE_NAME', 'Kettlebird'),
  admins: Object.fromEntries(
    e('ADMINS', 'admin:admin').split(',').map((p) => p.trim().split(/:(.*)/s).slice(0, 2))
  ),
  secret: e('SESSION_SECRET', 'dev-secret-change-me'),
  shippingCents: Number(e('SHIPPING_CENTS', 590)),
  freeShippingOverCents: Number(e('FREE_SHIPPING_OVER_CENTS', 5000)),
  currency: e('CURRENCY', 'eur'),
  paymentProvider: e('PAYMENT_PROVIDER', 'test'),
  stripeKey: e('STRIPE_SECRET_KEY', ''),
  stripeWebhookSecret: e('STRIPE_WEBHOOK_SECRET', ''),
  smtpUrl: e('SMTP_URL', ''),
  mailFrom: e('MAIL_FROM', 'Kettlebird <orders@example.com>'),
  ownerEmail: e('SHOP_OWNER_EMAIL', ''),
  dbFile: e('DB_FILE', path.join(ROOT, 'data', 'kettlebird.db')),
  uploadDir: e('UPLOAD_DIR', path.join(ROOT, 'data', 'uploads')),
};
