import { spawn } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';

const ROOT = resolve(import.meta.dirname, '..');

/** Starts the store on a free port (PORT=0) with a fresh temporary database. */
export default async function globalSetup(): Promise<() => Promise<void>> {
  const dataDir = mkdtempSync(join(tmpdir(), 'kettlebird-e2e-'));
  const child = spawn(process.execPath, [join(ROOT, 'src', 'server.ts')], {
    cwd: ROOT,
    env: { ...process.env, PORT: '0', DB_PATH: join(dataDir, 'kettlebird.db') },
    stdio: ['ignore', 'pipe', 'pipe'],
  });

  const url = await new Promise<string>((done, reject) => {
    let out = '';
    let err = '';
    let settled = false;
    const fail = (error: Error): void => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      if (child.exitCode === null) child.kill('SIGKILL');
      rmSync(dataDir, { recursive: true, force: true });
      reject(error);
    };
    const timer = setTimeout(() => fail(new Error(`Store did not start in time.\n${out}${err}`)), 15_000);
    child.stdout.setEncoding('utf8').on('data', (chunk: string) => {
      out += chunk;
      const match = /running at (http:\/\/localhost:\d+)/.exec(out);
      if (match && !settled) {
        settled = true;
        clearTimeout(timer);
        done(match[1]!);
      }
    });
    child.stderr.setEncoding('utf8').on('data', (chunk: string) => (err += chunk));
    child.on('error', (error) => fail(error));
    child.on('exit', (code) => {
      fail(new Error(`Store exited with code ${code} before starting.\n${out}${err}`));
    });
  });

  process.env.KETTLEBIRD_URL = url;

  return async () => {
    if (child.exitCode === null) {
      await new Promise<void>((done) => {
        child.once('exit', () => done());
        child.kill('SIGTERM');
      });
    }
    rmSync(dataDir, { recursive: true, force: true });
  };
}
