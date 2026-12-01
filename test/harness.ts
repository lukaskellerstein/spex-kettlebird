// Test harness (AD-25): boots the real createApp on port 0 against a freshly
// migrated data file in its own temp folder with `init` already run, and spawns
// the store's processes with a clean environment.

import { spawn } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { mkdtempSync, rmSync } from 'node:fs';
import { createServer } from 'node:net';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { createApp } from '../src/app.ts';
import type { CategorySlug } from '../src/catalog/index.ts';
import type { Db } from '../src/db/index.ts';
import { migrate, openDatabase } from '../src/db/index.ts';
import { systemClock } from '../src/lib/clock.ts';
import { createLog } from '../src/lib/log.ts';
import { loadSettings } from '../src/settings.ts';
import type { StoreSettings } from '../src/store/index.ts';
import { checkStoreSettings, saveStoreSettings } from '../src/store/index.ts';
import type { Router } from '../src/web/kernel/index.ts';
import { listen } from '../src/web/kernel/index.ts';

export const repoRoot = path.resolve(import.meta.dirname, '..');

export type LogEntry = { time: string; level: string; msg: string } & Record<string, unknown>;

export function makeTempDir(prefix = 'kettlebird-test-'): string {
  return mkdtempSync(path.join(tmpdir(), prefix));
}

// The settings every test store gets unless a test chooses others (OQ-1 is
// open: these are test values only).
export const testStoreSettings: StoreSettings = {
  currency: 'EUR',
  homeCountry: 'DE',
  locale: 'de-DE',
  timeZone: 'Europe/Berlin',
};

// The CLI arguments that record these settings: init --currency … --time-zone ….
export function initArgs(settings: StoreSettings = testStoreSettings): string[] {
  return [
    'init',
    '--currency',
    settings.currency,
    '--country',
    settings.homeCountry,
    '--locale',
    settings.locale,
    '--time-zone',
    settings.timeZone,
  ];
}

export type TestApp = {
  url: string;
  db: Db;
  dataFile: string;
  logs: LogEntry[];
  get(pathname: string, init?: RequestInit): Promise<Response>;
  close(): Promise<void>;
};

export type StartTestAppOptions = {
  // Registers extra routes, for example ones that throw.
  routes?: (router: Router) => void;
  // What `init` records; testStoreSettings by default.
  storeSettings?: StoreSettings;
};

export async function startTestApp({ routes, storeSettings = testStoreSettings }: StartTestAppOptions = {}): Promise<TestApp> {
  const dir = makeTempDir();
  const dataFile = path.join(dir, 'store.sqlite');
  const loaded = loadSettings({ APP_ENV: 'test', PORT: '0', DATA_FILE: dataFile });
  if (!loaded.ok) throw new Error(`test settings rejected: ${JSON.stringify(loaded.problems)}`);
  const { settings } = loaded;

  const logs: LogEntry[] = [];
  const clock = systemClock;
  const log = createLog({ clock, write: (line) => logs.push(JSON.parse(line) as LogEntry) });

  const db = openDatabase(settings.dataFile);
  migrate(db, { clock, log });
  // What `npm run cli -- init` does, minus the process.
  const checked = checkStoreSettings(storeSettings);
  if (!checked.ok) throw new Error(`test store settings rejected: ${JSON.stringify(checked.problems)}`);
  saveStoreSettings(db, checked.settings);
  const { router, handler } = createApp({ db, clock, log, settings });
  routes?.(router);
  const server = await listen(handler, { host: '127.0.0.1', port: 0 });
  const url = `http://127.0.0.1:${server.port}`;

  return {
    url,
    db,
    dataFile,
    logs,
    get: (pathname, init) => fetch(`${url}${pathname}`, init),
    async close() {
      await server.close({ graceMs: 0 });
      db.close();
      rmSync(dir, { recursive: true, force: true });
    },
  };
}

export function freePort(): Promise<number> {
  return new Promise((resolve, reject) => {
    const server = createServer();
    server.once('error', reject);
    server.listen(0, '127.0.0.1', () => {
      const { port } = server.address() as AddressInfo;
      server.close(() => resolve(port));
    });
  });
}

export type TestProduct = {
  kind: CategorySlug;
  name: string;
  // The stock of the product's one unit; null gives the product no unit at all.
  stock: number | null;
  hidden?: boolean;
  // A unique `test-<uuid>` slug unless given.
  slug?: string;
  shortText?: string;
  // The one unit's price (default 1000) and size label (default empty).
  priceMinor?: number;
  sizeLabel?: string;
};

export function insertTestProduct(
  db: Db,
  { kind, name, stock, hidden = false, slug = `test-${randomUUID()}`, shortText = '', priceMinor = 1000, sizeLabel = '' }: TestProduct,
): {
  productId: number;
  unitId: number | null;
  slug: string;
} {
  const product = db
    .prepare(
      `INSERT INTO products (category_id, slug, name, short_text, hidden)
       VALUES ((SELECT id FROM categories WHERE slug = ?), ?, ?, ?, ?)`,
    )
    .run(kind, slug, name, shortText, hidden ? 1 : 0);
  const productId = Number(product.lastInsertRowid);
  if (stock === null) return { productId, unitId: null, slug };
  const unitId = insertTestUnit(db, productId, { priceMinor, stock, sizeLabel });
  return { productId, unitId, slug };
}

export type TestUnit = {
  priceMinor: number;
  stock: number;
  sizeLabel?: string;
};

export function insertTestUnit(db: Db, productId: number, { priceMinor, stock, sizeLabel = '' }: TestUnit): number {
  const unit = db
    .prepare('INSERT INTO sellable_units (product_id, size_label, price_minor, stock) VALUES (?, ?, ?, ?)')
    .run(productId, sizeLabel, priceMinor, stock);
  return Number(unit.lastInsertRowid);
}

export type SpawnedStore = {
  stdout(): string;
  stderr(): string;
  logs(): LogEntry[];
  waitForLog(msg: string, timeoutMs?: number): Promise<LogEntry>;
  stop(): Promise<{ code: number | null; signal: NodeJS.Signals | null }>;
  exited: Promise<{ code: number | null; signal: NodeJS.Signals | null }>;
};

// Runs `node <script> <args>` from the repo root with only PATH plus the given
// keys in its environment, so nothing from the test runner leaks in.
export function spawnStore(script: string, args: readonly string[], env: Record<string, string>): SpawnedStore {
  const child = spawn(process.execPath, [script, ...args], {
    cwd: repoRoot,
    env: { PATH: process.env.PATH ?? '', ...env },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  let out = '';
  let err = '';
  const waiters: { msg: string; resolve: (entry: LogEntry) => void }[] = [];

  function parsedLogs(): LogEntry[] {
    const entries: LogEntry[] = [];
    for (const line of out.split('\n')) {
      if (line.trim() === '') continue;
      try {
        entries.push(JSON.parse(line) as LogEntry);
      } catch {
        // Not a log line; the tests look at stdout() for those.
      }
    }
    return entries;
  }

  function settleWaiters(): void {
    const entries = parsedLogs();
    for (const waiter of [...waiters]) {
      const entry = entries.find((candidate) => candidate.msg === waiter.msg);
      if (entry !== undefined) {
        waiters.splice(waiters.indexOf(waiter), 1);
        waiter.resolve(entry);
      }
    }
  }

  child.stdout.setEncoding('utf8');
  child.stderr.setEncoding('utf8');
  child.stdout.on('data', (chunk: string) => {
    out += chunk;
    settleWaiters();
  });
  child.stderr.on('data', (chunk: string) => {
    err += chunk;
  });

  const exited = new Promise<{ code: number | null; signal: NodeJS.Signals | null }>((resolve) => {
    child.once('close', (code, signal) => resolve({ code, signal }));
  });

  return {
    stdout: () => out,
    stderr: () => err,
    logs: parsedLogs,
    waitForLog(msg, timeoutMs = 15_000) {
      return new Promise<LogEntry>((resolve, reject) => {
        const timer = setTimeout(() => {
          reject(new Error(`no "${msg}" log within ${timeoutMs} ms\nstdout:\n${out}\nstderr:\n${err}`));
        }, timeoutMs);
        const finish = (entry: LogEntry): void => {
          clearTimeout(timer);
          resolve(entry);
        };
        waiters.push({ msg, resolve: finish });
        settleWaiters();
        void exited.then(() => {
          settleWaiters();
          const index = waiters.findIndex((waiter) => waiter.resolve === finish);
          if (index !== -1) {
            waiters.splice(index, 1);
            clearTimeout(timer);
            reject(new Error(`process exited before logging "${msg}"\nstdout:\n${out}\nstderr:\n${err}`));
          }
        });
      });
    },
    async stop() {
      if (child.exitCode === null && child.signalCode === null) child.kill('SIGTERM');
      return exited;
    },
    exited,
  };
}

export type CliResult = {
  code: number | null;
  logs: LogEntry[];
  stdout: string;
  stderr: string;
};

// Runs `node src/cli.ts <args>` to the end, with only PATH plus `env`.
export async function runCli(args: readonly string[], env: Record<string, string>): Promise<CliResult> {
  const cli = spawnStore('src/cli.ts', args, env);
  const { code } = await cli.exited;
  return { code, logs: cli.logs(), stdout: cli.stdout(), stderr: cli.stderr() };
}
