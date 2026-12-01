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
  /** Mail server for outgoing email. Null: every email goes to the outbox folder only. */
  smtp: SmtpConfig | null;
};

/** tls: encrypted from the start (port 465). starttls: encrypted after hello (port 587). none: only to this machine. */
export type SmtpSecurity = 'tls' | 'starttls' | 'none';

export type SmtpConfig = {
  host: string;
  port: number;
  security: SmtpSecurity;
  user?: string;
  password?: string;
  /** Our name in the SMTP hello: the host name of the store. */
  helloName: string;
};

export function loadConfig(env: NodeJS.ProcessEnv = process.env, cwd = process.cwd()): Config {
  const port = intFrom(env.PORT, 3000);
  const host = env.HOST || '127.0.0.1';
  const dataDir = path.resolve(cwd, env.DATA_DIR || 'data');
  const baseUrl = (env.BASE_URL || `http://localhost:${port}`).replace(/\/+$/, '');
  return {
    port,
    host,
    baseUrl,
    dataDir,
    dbFile: path.join(dataDir, 'kettlebird.db'),
    outboxDir: path.resolve(cwd, env.OUTBOX_DIR || 'outbox'),
    shopName: 'Kettlebird',
    shopEmail: env.SHOP_EMAIL || 'obchod@kettlebird.example',
    // In haléře (1 CZK = 100 haléřů): 99 Kč, free above 1 000 Kč of goods.
    shipping: { price: 9900, freeAbove: 100000 },
    unpaidOrderMinutes: intFrom(env.UNPAID_ORDER_MINUTES, 30),
    smtp: smtpFrom(env, new URL(baseUrl).hostname),
  };
}

const LOCAL_HOSTS = new Set(['localhost', '127.0.0.1', '::1']);

function smtpFrom(env: NodeJS.ProcessEnv, helloName: string): SmtpConfig | null {
  const host = env.SMTP_HOST;
  if (!host) return null;
  const security = (env.SMTP_SECURITY || 'starttls') as SmtpSecurity;
  if (!['tls', 'starttls', 'none'].includes(security)) {
    throw new Error(`SMTP_SECURITY must be tls, starttls or none, got "${security}"`);
  }
  if (security === 'none' && !LOCAL_HOSTS.has(host)) {
    throw new Error('SMTP_SECURITY=none sends the password and the emails unencrypted. Use it only with SMTP_HOST=localhost.');
  }
  const user = env.SMTP_USER || undefined;
  const password = env.SMTP_PASSWORD || undefined;
  if (Boolean(user) !== Boolean(password)) throw new Error('Set both SMTP_USER and SMTP_PASSWORD, or neither');
  const port = intFrom(env.SMTP_PORT, { tls: 465, starttls: 587, none: 25 }[security]);
  return { host, port, security, user, password, helloName };
}

function intFrom(value: string | undefined, fallback: number): number {
  if (value === undefined || value === '') return fallback;
  const n = Number(value);
  if (!Number.isInteger(n) || n < 0) throw new Error(`Expected a whole number, got "${value}"`);
  return n;
}
