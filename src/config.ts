import { join, resolve } from 'node:path';

/** The project folder: the one that holds package.json. */
export const ROOT = resolve(import.meta.dirname, '..');

export const PATHS = {
  migrations: join(ROOT, 'migrations'),
  seed: join(ROOT, 'seed'),
  public: join(ROOT, 'public'),
  backups: join(ROOT, 'backups'),
};

/** Where the store sells, what it sells in, and how it writes prices. */
export const SHOP = {
  name: 'Kettlebird',
  tagline: 'Loose-leaf tea, teapots and cups',
  // The store sells and ships only inside Czechia (decided 2026-12-01).
  country: 'CZ',
  countryName: 'Czechia',
  currency: 'CZK',
  // Prices are written the Czech way: 1 490 Kč.
  locale: 'cs-CZ',
  // Shipping: one flat charge for each order, in haléře. Change it here, and
  // restart the store. A saved order keeps the charge it was placed with.
  // 99 Kč for now (decided 2026-12-01).
  shippingCents: 9900,
} as const;

export type Config = {
  port: number;
  host: string;
  /** A file path, or ":memory:" for a database that lives only while the store runs. */
  databasePath: string;
};

/** Reads the settings from environment variables, with defaults that work as they are. */
export function loadConfig(env: NodeJS.ProcessEnv = process.env): Config {
  return {
    port: parsePort(env['PORT'] ?? '3000'),
    host: env['HOST'] || '127.0.0.1',
    databasePath: databasePath(env['KETTLEBIRD_DB']),
  };
}

function parsePort(value: string): number {
  const port = Number(value);
  if (!Number.isInteger(port) || port < 0 || port > 65535) {
    throw new Error(`PORT must be a number from 0 to 65535, not "${value}".`);
  }
  return port;
}

function databasePath(value: string | undefined): string {
  if (!value) return join(ROOT, 'data', 'kettlebird.db');
  return value === ':memory:' ? value : resolve(value);
}
