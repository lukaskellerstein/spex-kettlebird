import path from 'node:path';
import type { ShippingRule } from './shipping.ts';

export type Config = {
  /** TCP port of the web server. */
  port: number;
  /** Network interface. 127.0.0.1 keeps the store on this machine only. */
  host: string;
  /** Public address of the store, used in links inside emails and for the payment return. */
  baseUrl: string;
  /** Folder that holds the one data file (SQLite). */
  dataDir: string;
  dbFile: string;
  /** Folder where every outgoing email is written as an .eml file. */
  outboxDir: string;
  shopName: string;
  /** Sender of customer emails, and receiver of "new order" emails for the owners. */
  shopEmail: string;
  /** Shipping charge per order, and the goods total above which shipping is free. */
  shipping: ShippingRule;
  /** An unpaid order holds its stock for this long, then it is cancelled. */
  unpaidOrderMinutes: number;
};

export function loadConfig(env: NodeJS.ProcessEnv = process.env, cwd = process.cwd()): Config {
  const port = intFrom(env.PORT, 3000);
  const host = env.HOST || '127.0.0.1';
  const dataDir = path.resolve(cwd, env.DATA_DIR || 'data');
  return {
    port,
    host,
    baseUrl: (env.BASE_URL || `http://localhost:${port}`).replace(/\/+$/, ''),
    dataDir,
    dbFile: path.join(dataDir, 'kettlebird.db'),
    outboxDir: path.resolve(cwd, env.OUTBOX_DIR || 'outbox'),
    shopName: 'Kettlebird',
    shopEmail: env.SHOP_EMAIL || 'obchod@kettlebird.example',
    // In haléře (1 CZK = 100 haléřů): 99 Kč, free above 1 000 Kč of goods.
    shipping: { price: 9900, freeAbove: 100000 },
    unpaidOrderMinutes: intFrom(env.UNPAID_ORDER_MINUTES, 30),
  };
}

function intFrom(value: string | undefined, fallback: number): number {
  if (value === undefined || value === '') return fallback;
  const n = Number(value);
  if (!Number.isInteger(n) || n < 0) throw new Error(`Expected a whole number, got "${value}"`);
  return n;
}
