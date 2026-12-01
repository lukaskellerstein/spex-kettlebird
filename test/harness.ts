// Test harness (AD-25): boots the real createApp on port 0 against a freshly
// migrated data file in its own temp folder with `init` already run, and spawns
// the store's processes with a clean environment.

import { spawn } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { mkdtempSync, rmSync } from 'node:fs';
import { request as httpRequest } from 'node:http';
import type { IncomingHttpHeaders } from 'node:http';
import { createServer } from 'node:net';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import path from 'node:path';
import type { App } from '../src/app.ts';
import { createApp } from '../src/app.ts';
import type { CategorySlug } from '../src/catalog/index.ts';
import type { Db } from '../src/db/index.ts';
import { migrate, openDatabase } from '../src/db/index.ts';
import type { Clock } from '../src/lib/clock.ts';
import { createLog } from '../src/lib/log.ts';
import type { JobRunner } from '../src/ops/index.ts';
import { backup } from '../src/ops/index.ts';
import { loadSettings } from '../src/settings.ts';
import type { StoreSettings } from '../src/store/index.ts';
import { checkStoreSettings, saveStoreSettings } from '../src/store/index.ts';
import type { RequestListener, Router, RunningServer } from '../src/web/kernel/index.ts';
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

// A controllable clock (AD-25). It follows real time plus whatever `advance`
// added, unless frozen at `frozenAt`; then only `advance` moves it.
export type TestClock = Clock & { advance(ms: number): void };

export function createTestClock({ frozenAt }: { frozenAt?: string | Date } = {}): TestClock {
  let offset = 0;
  const frozen = frozenAt === undefined ? undefined : new Date(frozenAt).getTime();
  return {
    now: () => new Date((frozen ?? Date.now()) + offset),
    monotonicMs: () => (frozen === undefined ? performance.now() : 0) + offset,
    advance(ms) {
      offset += ms;
    },
  };
}

export type TestResponse = {
  status: number;
  headers: IncomingHttpHeaders;
  body: string;
};

export type TestRequest = {
  method?: string;
  // The request-target, sent exactly as given.
  path: string;
  // Host defaults to the public origin's host unless given here.
  headers?: Record<string, string | string[]>;
  // Sends no Host header at all.
  omitHost?: boolean;
  // A string or bytes go out with Content-Length; a list of chunks goes out
  // chunked, one write per chunk.
  body?: string | Uint8Array | Uint8Array[];
};

export type TestApp = {
  // Where the server listens: http://127.0.0.1:<port>.
  url: string;
  // PUBLIC_ORIGIN: the listening address unless the test chose another.
  origin: string;
  db: Db;
  dataFile: string;
  backupDir: string;
  logs: LogEntry[];
  clock: TestClock;
  // Started; tests drive them with the clock and tick().
  jobs: JobRunner;
  flushTiming: () => number;
  // fetch: its Host is the listening address, so only for the default origin.
  get(pathname: string, init?: RequestInit): Promise<Response>;
  // A URL-encoded form post, as a browser on this store sends it.
  post(pathname: string, fields: Record<string, string> | URLSearchParams): Promise<Response>;
  // Any request over node:http, with Host set to the origin's host by default.
  request(request: TestRequest): Promise<TestResponse>;
  close(): Promise<void>;
};

export type StartTestAppOptions = {
  // Registers extra routes, for example ones that throw.
  routes?: (router: Router) => void;
  // What `init` records; testStoreSettings by default.
  storeSettings?: StoreSettings;
  // PUBLIC_ORIGIN; by default the listening address, http://127.0.0.1:<port>.
  publicOrigin?: string;
  trustProxy?: boolean;
  clock?: TestClock;
};

// Listens on 127.0.0.1, port 0, then builds the listener with the origin that
// address gives: for code that needs PUBLIC_ORIGIN before it can serve.
export async function listenWithOrigin(
  build: (origin: string) => RequestListener | Promise<RequestListener>,
): Promise<{ origin: string; server: RunningServer }> {
  let listener: RequestListener | undefined;
  const server = await listen(
    (req, res) => {
      if (listener === undefined) res.destroy();
      else listener(req, res);
    },
    { host: '127.0.0.1', port: 0 },
  );
  const origin = `http://127.0.0.1:${server.port}`;
  try {
    listener = await build(origin);
  } catch (error) {
    await server.close({ graceMs: 0 });
    throw error;
  }
  return { origin, server };
}

// Sends one request over node:http to the server at `url`, with Host `host`
// unless the request names its own or asks for none.
export function sendRequest(url: string, host: string, request: TestRequest): Promise<TestResponse> {
  const { hostname, port } = new URL(url);
  const { method = 'GET', path: target, headers = {}, omitHost = false, body } = request;
  const outgoing: Record<string, string | string[]> = { ...headers };
  if (!omitHost && !Object.keys(outgoing).some((name) => name.toLowerCase() === 'host')) outgoing.Host = host;
  if (Array.isArray(body)) outgoing['Transfer-Encoding'] = 'chunked';
  else if (body !== undefined) outgoing['Content-Length'] = String(typeof body === 'string' ? Buffer.byteLength(body) : body.byteLength);
  return new Promise((resolve, reject) => {
    const req = httpRequest({ host: hostname, port, method, path: target, headers: outgoing, setHost: false }, (res) => {
      const chunks: Buffer[] = [];
      res.on('data', (chunk: Buffer) => chunks.push(chunk));
      res.on('end', () => resolve({ status: res.statusCode ?? 0, headers: res.headers, body: Buffer.concat(chunks).toString('utf8') }));
      res.on('error', reject);
    });
    req.on('error', reject);
    if (Array.isArray(body)) {
      for (const chunk of body) req.write(chunk);
      req.end();
    } else {
      req.end(body);
    }
  });
}

export async function startTestApp({
  routes,
  storeSettings = testStoreSettings,
  publicOrigin,
  trustProxy = false,
  clock = createTestClock(),
}: StartTestAppOptions = {}): Promise<TestApp> {
  const dir = makeTempDir();
  const dataFile = path.join(dir, 'store.sqlite');
  const backupDir = path.join(dir, 'backups');
  const logs: LogEntry[] = [];
  const log = createLog({ clock, write: (line) => logs.push(JSON.parse(line) as LogEntry) });

  let built: { app: App; db: Db; origin: string } | undefined;
  const { server } = await listenWithOrigin(async (listening) => {
    const loaded = loadSettings({
      APP_ENV: 'test',
      PORT: '0',
      PUBLIC_ORIGIN: publicOrigin ?? listening,
      TRUST_PROXY: trustProxy ? '1' : '0',
      DATA_FILE: dataFile,
      BACKUP_DIR: backupDir,
    });
    if (!loaded.ok) throw new Error(`test settings rejected: ${JSON.stringify(loaded.problems)}`);
    const { settings } = loaded;
    const db = openDatabase(settings.dataFile);
    // What boot and `npm run cli -- init` do, minus the process. A fresh file
    // never takes a backup.
    await migrate(db, { clock, log, takeBackup: () => backup(db, { dir: backupDir, clock, log }) });
    const checked = checkStoreSettings(storeSettings);
    if (!checked.ok) throw new Error(`test store settings rejected: ${JSON.stringify(checked.problems)}`);
    saveStoreSettings(db, checked.settings);
    const app = createApp({ db, clock, log, settings });
    routes?.(app.router);
    built = { app, db, origin: settings.publicOrigin };
    return app.handler;
  });
  if (built === undefined) throw new Error('the test app was not built');
  const { app, db, origin } = built;
  app.jobs.start();
  const url = `http://127.0.0.1:${server.port}`;
  const host = new URL(origin).host;

  return {
    url,
    origin,
    db,
    dataFile,
    backupDir,
    logs,
    clock,
    jobs: app.jobs,
    flushTiming: app.flushTiming,
    get: (pathname, init) => fetch(`${url}${pathname}`, init),
    post: (pathname, fields) =>
      fetch(`${url}${pathname}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded', 'Sec-Fetch-Site': 'same-origin' },
        body: new URLSearchParams(fields).toString(),
      }),
    request: (request) => sendRequest(url, host, request),
    async close() {
      await app.jobs.stop();
      await server.close({ graceMs: 0 });
      // A test may have closed the data file itself.
      if (db.isOpen) db.close();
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

// Runs `node <nodeArgs> <script> <args>` from the repo root with only PATH plus
// the given keys in its environment, so nothing from the test runner leaks in.
export function spawnStore(
  script: string,
  args: readonly string[],
  env: Record<string, string>,
  { nodeArgs = [] }: { nodeArgs?: readonly string[] } = {},
): SpawnedStore {
  const child = spawn(process.execPath, [...nodeArgs, script, ...args], {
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
export async function runCli(
  args: readonly string[],
  env: Record<string, string>,
  options: { nodeArgs?: readonly string[] } = {},
): Promise<CliResult> {
  const cli = spawnStore('src/cli.ts', args, env, options);
  const { code } = await cli.exited;
  return { code, logs: cli.logs(), stdout: cli.stdout(), stderr: cli.stderr() };
}
