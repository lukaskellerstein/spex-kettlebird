import { fileURLToPath } from 'node:url';
import { join, resolve } from 'node:path';

type Env = Record<string, string | undefined>;

/** The folder of the repo, with no slash at the end. */
export const repoRoot = fileURLToPath(new URL('..', import.meta.url)).replace(/\/$/, '');

/** The one data file. Set KETTLEBIRD_DATA to use another file. */
export function dataFile(env: Env = process.env): string {
  const value = env.KETTLEBIRD_DATA?.trim();
  return value ? resolve(value) : join(repoRoot, 'data', 'kettlebird.sqlite');
}

/** The outbox folder, where each mail is written as one .eml file (spec 002, D2). */
export function outboxDir(env: Env = process.env): string {
  const value = env.KETTLEBIRD_OUTBOX?.trim();
  return value ? resolve(value) : join(repoRoot, 'data', 'outbox');
}

/** The HTTP port. Set PORT to use another one. 0 picks a free port. */
export function port(env: Env = process.env): number {
  const value = env.PORT?.trim();
  if (!value) return 3000;
  const n = Number(value);
  if (!Number.isInteger(n) || n < 0 || n > 65535) throw new Error(`PORT: ${value}`);
  return n;
}
