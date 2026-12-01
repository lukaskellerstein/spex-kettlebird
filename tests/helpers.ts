// Shared helpers for the node:test suites.

import { spawn } from 'node:child_process';
import fs from 'node:fs';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import os from 'node:os';
import path from 'node:path';
import type { DatabaseSync } from 'node:sqlite';
import { openOrCreate } from '../src/db/open.ts';
import { createHandler } from '../src/routes.ts';

export const REPO = path.resolve(import.meta.dirname, '..');
export const TEST_SEED = path.join(REPO, 'tests', 'fixtures', 'seed');
export const BAD_SEEDS = path.join(REPO, 'tests', 'fixtures', 'bad-seeds');
export const SAMPLE_SEED = path.join(REPO, 'seed');
export const LAUNCHER = path.join(REPO, 'bin', 'kettlebird.js');

type HasAfter = { after: (fn: () => void | Promise<void>) => void };

/** A new, empty folder in the system temp folder, removed after the test. */
export function tempDir(t: HasAfter, prefix = 'kettlebird-'): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), prefix));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  return dir;
}

export type TestServer = { base: string; port: number; db: DatabaseSync; dbPath: string };

/** The store's request handler on a free port, with a new data file from the test seed. */
export async function startTestServer(t: HasAfter, seedDir = TEST_SEED): Promise<TestServer> {
  const dbPath = path.join(tempDir(t), 'kettlebird.db');
  const { db } = openOrCreate(dbPath, seedDir);
  const server = http.createServer(createHandler(db));
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  t.after(async () => {
    server.closeAllConnections();
    await new Promise<void>((resolve) => server.close(() => resolve()));
    if (db.isOpen) db.close();
  });
  const { port } = server.address() as AddressInfo;
  return { base: `http://127.0.0.1:${port}`, port, db, dbPath };
}

export type Child = {
  /** Everything the process printed so far, stdout and stderr together. */
  output: () => string;
  stdout: () => string;
  stderr: () => string;
  /** Waits until the output matches, and returns the match. */
  waitFor: (pattern: RegExp, timeoutMs?: number) => Promise<RegExpMatchArray>;
  exited: Promise<{ code: number | null; signal: NodeJS.Signals | null }>;
  kill: (signal?: NodeJS.Signals) => void;
};

/** Runs a command as a child process, as an owner would, and collects its output. */
export function runChild(
  t: HasAfter,
  command: string,
  args: string[],
  env: Record<string, string | undefined> = {},
): Child {
  const child = spawn(command, args, { cwd: REPO, env: { ...process.env, ...env }, stdio: ['ignore', 'pipe', 'pipe'] });
  let out = '';
  let err = '';
  const listeners = new Set<() => void>();
  child.stdout.setEncoding('utf8').on('data', (s: string) => { out += s; listeners.forEach((f) => f()); });
  child.stderr.setEncoding('utf8').on('data', (s: string) => { err += s; listeners.forEach((f) => f()); });
  let done = false;
  const exited = new Promise<{ code: number | null; signal: NodeJS.Signals | null }>((resolve) => {
    child.on('exit', (code, signal) => {
      done = true;
      listeners.forEach((f) => f());
      resolve({ code, signal });
    });
  });
  t.after(async () => {
    if (!done) {
      child.kill('SIGKILL');
      await exited;
    }
  });
  const output = () => out + err;
  return {
    output,
    stdout: () => out,
    stderr: () => err,
    exited,
    kill: (signal = 'SIGINT') => child.kill(signal),
    waitFor: (pattern, timeoutMs = 10_000) =>
      new Promise((resolve, reject) => {
        const check = () => {
          const match = output().match(pattern);
          if (match) {
            cleanup();
            resolve(match);
          } else if (done) {
            cleanup();
            reject(new Error(`process ended before ${pattern} showed. Output:\n${output()}`));
          }
        };
        const timer = setTimeout(() => {
          cleanup();
          reject(new Error(`timed out waiting for ${pattern}. Output:\n${output()}`));
        }, timeoutMs);
        const cleanup = () => {
          clearTimeout(timer);
          listeners.delete(check);
        };
        listeners.add(check);
        check();
      }),
  };
}

/** Starts the store through the launcher, with a temp data file and the test seed. */
export function runStore(t: HasAfter, env: Record<string, string | undefined> = {}, command = 'start'): Child {
  return runChild(t, process.execPath, [LAUNCHER, command], {
    PORT: '0',
    HOST: undefined,
    KETTLEBIRD_SEED_DIR: TEST_SEED,
    ...env,
  });
}

export const OPEN_LINE = /Kettlebird is open at http:\/\/localhost:(\d+)/;

/** A port that was free a moment ago. */
export async function freePort(): Promise<number> {
  const server = http.createServer();
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address() as AddressInfo;
  await new Promise<void>((resolve) => server.close(() => resolve()));
  return port;
}

/** A GET with the path sent exactly as written (fetch would clean up `..`). */
export function rawGet(port: number, rawPath: string): Promise<{ status: number; body: string }> {
  return new Promise((resolve, reject) => {
    const req = http.request({ host: '127.0.0.1', port, path: rawPath, method: 'GET' }, (res) => {
      let body = '';
      res.setEncoding('utf8');
      res.on('data', (chunk: string) => (body += chunk));
      res.on('end', () => resolve({ status: res.statusCode ?? 0, body }));
    });
    req.on('error', reject);
    req.end();
  });
}
