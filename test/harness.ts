// Test harness (AD-25): boots the real createApp on port 0 against a freshly
// migrated data file in its own temp folder, and spawns the store's processes
// with a clean environment.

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
import type { Router } from '../src/web/kernel/index.ts';
import { listen } from '../src/web/kernel/index.ts';

export const repoRoot = path.resolve(import.meta.dirname, '..');

export type LogEntry = { time: string; level: string; msg: string } & Record<string, unknown>;

export function makeTempDir(prefix = 'kettlebird-test-'): string {
  return mkdtempSync(path.join(tmpdir(), prefix));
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
};

export async function startTestApp({ routes }: StartTestAppOptions = {}): Promise<TestApp> {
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
};

export function insertTestProduct(db: Db, { kind, name, stock, hidden = false }: TestProduct): {
  productId: number;
  unitId: number | null;
} {
  const product = db
    .prepare(
      `INSERT INTO products (category_id, slug, name, hidden)
       VALUES ((SELECT id FROM categories WHERE slug = ?), ?, ?, ?)`,
    )
    .run(kind, `test-${randomUUID()}`, name, hidden ? 1 : 0);
  const productId = Number(product.lastInsertRowid);
  if (stock === null) return { productId, unitId: null };
  const unit = db
    .prepare("INSERT INTO sellable_units (product_id, size_label, price_minor, stock) VALUES (?, '', 1000, ?)")
    .run(productId, stock);
  return { productId, unitId: Number(unit.lastInsertRowid) };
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
