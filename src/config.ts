import path from 'node:path';

const root = path.resolve(import.meta.dirname, '..');

/**
 * Facts about the store itself. Kettlebird sells and ships only in Czechia,
 * so prices are in Czech koruna and use the Czech number format, for example
 * "189 Kč". Prices in the database are whole hundredths (haléř): 18900 is
 * 189 Kč. `locale` is for numbers only; the page text is English.
 */
export const store = {
  name: 'Kettlebird',
  country: 'CZ',
  currency: 'CZK',
  locale: 'cs-CZ',
} as const;

/**
 * What shipping costs: one flat charge for each order, whatever is in it.
 * 99 Kč is a placeholder until the owners settle the amount (bead kb-cqj.1).
 * Change it here only; the basket, the checkout and new orders all read it.
 * An order that is already saved keeps the charge it had.
 */
export const shipping = {
  flatCents: 9900,
} as const;

export const paths = {
  root,
  public: path.join(root, 'public'),
  seed: path.join(root, 'seed', 'catalog.json'),
  data: path.join(root, 'data'),
  backups: path.join(root, 'backups'),
} as const;

type Env = Record<string, string | undefined>;

/** The one data file. `KETTLEBIRD_DB=:memory:` gives a throwaway store. */
export function databasePath(env: Env = process.env): string {
  return env.KETTLEBIRD_DB || path.join(paths.data, 'kettlebird.db');
}

export function serverAddress(env: Env = process.env): { host: string; port: number } {
  const port = Number(env.PORT || 3000);
  if (!Number.isInteger(port) || port < 0 || port > 65535) {
    throw new Error(`PORT must be a number from 0 to 65535, not "${env.PORT}".`);
  }
  return { host: env.HOST || '127.0.0.1', port };
}
