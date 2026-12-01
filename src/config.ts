// All settings come from environment variables (or a .env file next to
// package.json). See .env.example for the full list with explanations.

import path from 'node:path';

export interface Config {
  production: boolean;
  port: number;
  /** Public address of the store, e.g. https://kettlebird.example. No trailing slash. */
  baseUrl: string;
  dataDir: string;
  dbPath: string;
  backupDir: string;
  backupKeep: number;

  shopName: string;
  /** Where "new order" alerts go. */
  shopEmail: string;
  /** Sender of all emails, e.g. "Kettlebird <orders@kettlebird.example>". */
  mailFrom: string;
  /** smtp(s)://user:pass@host:port. Empty: emails are printed to the log instead. */
  smtpUrl: string;
  /** True when a proxy (Caddy, a hosting platform) sits in front of the store. */
  trustProxy: boolean;

  currency: string;
  locale: string;
  /** ISO 3166 code of the one country we ship to. */
  country: string;
  timeZone: string;

  payments: 'stripe' | 'fake';
  stripeSecretKey: string;
  stripeWebhookSecret: string;
}

export class ConfigError extends Error {}

export function loadConfig(env: NodeJS.ProcessEnv = process.env): Config {
  const production = env.NODE_ENV === 'production';
  const port = Number(env.PORT ?? 3000);
  const baseUrl = (env.BASE_URL ?? `http://localhost:${port}`).replace(/\/+$/, '');
  const dataDir = path.resolve(env.DATA_DIR ?? 'data');
  const stripeSecretKey = env.STRIPE_SECRET_KEY ?? '';
  const payments = (env.PAYMENTS ?? (stripeSecretKey ? 'stripe' : 'fake')) as Config['payments'];

  const config: Config = {
    production,
    port,
    baseUrl,
    dataDir,
    dbPath: path.join(dataDir, 'kettlebird.sqlite'),
    backupDir: path.resolve(env.BACKUP_DIR ?? path.join(dataDir, 'backups')),
    backupKeep: Number(env.BACKUP_KEEP ?? 14),
    shopName: env.SHOP_NAME ?? 'Kettlebird',
    shopEmail: env.SHOP_EMAIL ?? 'shop@localhost',
    mailFrom: env.MAIL_FROM ?? `${env.SHOP_NAME ?? 'Kettlebird'} <${env.SHOP_EMAIL ?? 'shop@localhost'}>`,
    smtpUrl: env.SMTP_URL ?? '',
    trustProxy: env.TRUST_PROXY === '1' || env.TRUST_PROXY === 'true',
    currency: (env.CURRENCY ?? 'EUR').toUpperCase(),
    locale: env.LOCALE ?? 'en-IE',
    country: (env.COUNTRY ?? 'IE').toUpperCase(),
    timeZone: env.TIME_ZONE ?? Intl.DateTimeFormat().resolvedOptions().timeZone,
    payments,
    stripeSecretKey,
    stripeWebhookSecret: env.STRIPE_WEBHOOK_SECRET ?? '',
  };

  const problems: string[] = [];
  if (!Number.isInteger(port) || port < 0 || port > 65535) problems.push('PORT must be a port number.');
  if (!/^https?:\/\/[^/]+$/.test(baseUrl)) problems.push('BASE_URL must look like https://shop.example (no path).');
  if (payments !== 'stripe' && payments !== 'fake') problems.push('PAYMENTS must be "stripe" or "fake".');
  if (payments === 'stripe' && !stripeSecretKey) problems.push('PAYMENTS=stripe needs STRIPE_SECRET_KEY.');
  if (!Number.isInteger(config.backupKeep) || config.backupKeep < 1) problems.push('BACKUP_KEEP must be 1 or more.');
  try {
    new Intl.NumberFormat(config.locale, { style: 'currency', currency: config.currency });
  } catch {
    problems.push('CURRENCY or LOCALE is not valid.');
  }
  if (!/^[A-Z]{2}$/.test(config.country)) problems.push('COUNTRY must be a two-letter code, e.g. IE.');

  if (production) {
    if (payments === 'fake') problems.push('In production, set STRIPE_SECRET_KEY. Fake payments are for testing only.');
    if (payments === 'stripe' && !config.stripeWebhookSecret) problems.push('In production, set STRIPE_WEBHOOK_SECRET.');
    if (!baseUrl.startsWith('https://')) problems.push('In production, BASE_URL must start with https://.');
    if (!config.smtpUrl) problems.push('In production, set SMTP_URL so that customers get their emails.');
    if (!env.SHOP_EMAIL) problems.push('In production, set SHOP_EMAIL.');
  }

  if (problems.length) throw new ConfigError(`Configuration problems:\n  - ${problems.join('\n  - ')}`);
  return config;
}

/** A config for tests: in-memory database, fake payments. */
export function testConfig(overrides: Partial<Config> = {}): Config {
  return {
    ...loadConfig({ DATA_DIR: 'data-test', BASE_URL: 'http://shop.test', TIME_ZONE: 'UTC' }),
    dbPath: ':memory:',
    ...overrides,
  };
}
