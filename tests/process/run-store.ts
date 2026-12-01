// Test helper: starts the real store as a child process (bin/start.mjs, or the launcher).
import { type ChildProcessWithoutNullStreams, spawn } from 'node:child_process';
import fs from 'node:fs/promises';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';

export const REPO_ROOT = path.resolve(import.meta.dirname, '../..');

/** A port that is free now, on 127.0.0.1. */
export function freePort(): Promise<number> {
  return new Promise((resolve, reject) => {
    const server = net.createServer();
    server.on('error', reject);
    server.listen(0, '127.0.0.1', () => {
      const { port } = server.address() as net.AddressInfo;
      server.close(() => resolve(port));
    });
  });
}

/** A new empty temp folder. */
export function tempDir(prefix = 'kb-process-'): Promise<string> {
  return fs.mkdtemp(path.join(os.tmpdir(), prefix));
}

export type Exit = { code: number | null; signal: NodeJS.Signals | null };

export type RunningStore = {
  child: ChildProcessWithoutNullStreams;
  /** Everything the store printed so far, stdout and stderr together. */
  output(): string;
  /** Waits until the output has this text. Fails on a timeout, or when the store ends first. */
  waitForOutput(text: string, timeoutMs?: number): Promise<void>;
  exited: Promise<Exit>;
};

const running = new Set<ChildProcessWithoutNullStreams>();

/** Starts the store from the repo root. Settings come from env. */
export function startStore({
  env = {},
  command,
}: {
  env?: Record<string, string>;
  command?: string[];
} = {}): RunningStore {
  const [file, ...args] = command ?? [process.execPath, 'bin/start.mjs'];
  const childEnv: NodeJS.ProcessEnv = { ...process.env, ...env };
  delete childEnv.NODE_TEST_CONTEXT;
  const child = spawn(file as string, args, { cwd: REPO_ROOT, env: childEnv });
  running.add(child);

  let output = '';
  const changed = new Set<() => void>();
  const onData = (chunk: Buffer): void => {
    output += chunk.toString('utf8');
    for (const listener of changed) listener();
  };
  child.stdout.on('data', onData);
  child.stderr.on('data', onData);

  const exited = new Promise<Exit>((resolve) => {
    child.on('close', (code, signal) => {
      running.delete(child);
      resolve({ code, signal });
      for (const listener of changed) listener();
    });
  });

  let ended = false;
  void exited.then(() => {
    ended = true;
  });

  function waitForOutput(text: string, timeoutMs = 10_000): Promise<void> {
    return new Promise((resolve, reject) => {
      const check = (): void => {
        if (output.includes(text)) {
          done();
          resolve();
        } else if (ended) {
          done();
          reject(new Error(`The store ended before it printed "${text}". Output:\n${output}`));
        }
      };
      const timer = setTimeout(() => {
        done();
        reject(new Error(`No "${text}" after ${timeoutMs} ms. Output:\n${output}`));
      }, timeoutMs);
      const done = (): void => {
        clearTimeout(timer);
        changed.delete(check);
      };
      changed.add(check);
      check();
    });
  }

  return { child, output: () => output, waitForOutput, exited };
}

/** Kills every store that still runs. Use it in an after() hook. */
export function killAll(): void {
  for (const child of running) child.kill('SIGKILL');
}

/** Gets the store page from a running store. */
export async function getPage(port: number): Promise<{ status: number; html: string }> {
  const res = await fetch(`http://127.0.0.1:${port}/`);
  return { status: res.status, html: await res.text() };
}

/** True when nothing listens on the port. */
export function portIsClosed(port: number): Promise<boolean> {
  return new Promise((resolve) => {
    const socket = net.connect(port, '127.0.0.1');
    socket.once('connect', () => {
      socket.destroy();
      resolve(false);
    });
    socket.once('error', () => resolve(true));
  });
}
