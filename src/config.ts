import path from 'node:path';
import { UserError } from './errors.ts';

/** The repo folder: one level above `src/`. Default paths start here, not at the cwd. */
export const REPO_ROOT = path.resolve(import.meta.dirname, '..');

export type Config = {
  port: number;
  host: string;
  /** The one data file of the store. */
  dbPath: string;
  /** The folder with `catalog.json` and `photos/`. For tests only; owners keep the default. */
  seedDir: string;
  /** Where `npm run backup` writes its copies: next to the data folder, in `backups/`. */
  backupDir: string;
};

export class ConfigError extends UserError {}

/** A path as the owners read it: relative to the repo folder when it is inside it. */
export function displayPath(file: string): string {
  const relative = path.relative(REPO_ROOT, file);
  return relative.startsWith('..') || path.isAbsolute(relative) ? file : relative;
}

function fromRepo(value: string): string {
  return path.resolve(REPO_ROOT, value);
}

function readPort(value: string | undefined): number {
  if (value === undefined || value === '') return 3000;
  if (!/^\d{1,5}$/.test(value) || Number(value) > 65535) {
    throw new ConfigError(`PORT must be a whole number from 0 to 65535, not "${value}".`);
  }
  return Number(value);
}

export function loadConfig(env: NodeJS.ProcessEnv = process.env): Config {
  return {
    port: readPort(env.PORT),
    host: env.HOST || '127.0.0.1',
    dbPath: fromRepo(env.KETTLEBIRD_DB || 'data/kettlebird.db'),
    seedDir: fromRepo(env.KETTLEBIRD_SEED_DIR || 'seed'),
    backupDir: fromRepo(env.KETTLEBIRD_BACKUP_DIR || 'backups'),
  };
}
