// The only code that reads process.env (AD-20). Every key it reads is listed in
// settings.example.env, and changes in the same commit as this file.

import path from 'node:path';

export type AppEnv = 'development' | 'test' | 'production';

export type SettingsKey = 'APP_ENV' | 'HOST' | 'PORT' | 'PUBLIC_ORIGIN' | 'TRUST_PROXY' | 'DATA_FILE' | 'BACKUP_DIR';

export type Settings = {
  appEnv: AppEnv;
  host: string;
  port: number;
  // The store's origin as browsers see it (AD-24): scheme, host and port only.
  publicOrigin: string;
  // Whether the rightmost X-Forwarded-For entry is the client's address (AD-24).
  trustProxy: boolean;
  dataFile: string;
  backupDir: string;
};

// `reason` never repeats the value it complains about.
export type SettingsProblem = {
  key: SettingsKey;
  reason: string;
};

export type SettingsResult =
  | { ok: true; settings: Settings }
  | { ok: false; problems: SettingsProblem[] };

export type SettingsEnv = Readonly<Record<string, string | undefined>>;

const appEnvs: readonly AppEnv[] = ['development', 'test', 'production'];

const repoRoot = path.resolve(import.meta.dirname, '..');

// Development's default data file, under the git-ignored var/ folder.
export const devDataFile = path.join(repoRoot, 'var', 'kettlebird.dev.sqlite');

function isAppEnv(value: string | undefined): value is AppEnv {
  return appEnvs.some((appEnv) => appEnv === value);
}

function isSet(value: string | undefined): value is string {
  return value !== undefined && value !== '';
}

// The origin of an http(s) URL with no user, no path but `/`, and no query or
// fragment (an empty `?` or `#` included); undefined otherwise.
function parseOrigin(raw: string): string | undefined {
  if (raw.trim() !== raw || /[?#]/.test(raw)) return undefined;
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    return undefined;
  }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') return undefined;
  if (url.username !== '' || url.password !== '' || url.hostname === '') return undefined;
  if (url.pathname !== '/') return undefined;
  return url.origin;
}

export function loadSettings(env: SettingsEnv = process.env): SettingsResult {
  // Read every key up front, so the set of keys read never depends on the values.
  const rawAppEnv = env.APP_ENV;
  const rawHost = env.HOST;
  const rawPort = env.PORT;
  const rawPublicOrigin = env.PUBLIC_ORIGIN;
  const rawTrustProxy = env.TRUST_PROXY;
  const rawDataFile = env.DATA_FILE;
  const rawBackupDir = env.BACKUP_DIR;

  const problems: SettingsProblem[] = [];

  let appEnv: AppEnv | undefined;
  if (!isSet(rawAppEnv)) {
    problems.push({ key: 'APP_ENV', reason: 'required: development, test or production' });
  } else if (isAppEnv(rawAppEnv)) {
    appEnv = rawAppEnv;
  } else {
    problems.push({ key: 'APP_ENV', reason: 'must be exactly development, test or production' });
  }

  const host = isSet(rawHost) ? rawHost : '127.0.0.1';

  let port: number | undefined = 3000;
  if (isSet(rawPort)) {
    const parsed = /^\d{1,5}$/.test(rawPort) ? Number(rawPort) : Number.NaN;
    if (Number.isInteger(parsed) && parsed >= 0 && parsed <= 65535) {
      port = parsed;
    } else {
      port = undefined;
      problems.push({ key: 'PORT', reason: 'must be digits only, 0 to 65535' });
    }
  }

  let publicOrigin = '';
  if (isSet(rawPublicOrigin)) {
    const origin = parseOrigin(rawPublicOrigin);
    if (origin === undefined) {
      problems.push({
        key: 'PUBLIC_ORIGIN',
        reason: 'must be an http or https origin such as https://shop.example: no user, path, query or fragment',
      });
    } else {
      publicOrigin = origin;
    }
  } else if (appEnv === 'development') {
    // The Host check (AD-24) then lets `PORT=3001 npm run dev` serve http://localhost:3001.
    if (port === 0) {
      problems.push({ key: 'PUBLIC_ORIGIN', reason: 'required when PORT is 0: the default needs the port' });
    } else if (port !== undefined) {
      publicOrigin = `http://localhost:${port}`;
    }
  } else if (appEnv !== undefined) {
    problems.push({ key: 'PUBLIC_ORIGIN', reason: 'required outside development' });
  }

  let trustProxy = false;
  if (rawTrustProxy === '1') {
    trustProxy = true;
  } else if (rawTrustProxy !== undefined && rawTrustProxy !== '' && rawTrustProxy !== '0') {
    problems.push({ key: 'TRUST_PROXY', reason: 'must be 1 (behind the proxy) or 0' });
  }

  let dataFile = '';
  if (isSet(rawDataFile)) {
    dataFile = path.resolve(rawDataFile);
  } else if (appEnv === 'development') {
    dataFile = devDataFile;
  } else if (appEnv !== undefined) {
    problems.push({ key: 'DATA_FILE', reason: 'required outside development' });
  }

  let backupDir = '';
  if (isSet(rawBackupDir)) {
    backupDir = path.resolve(rawBackupDir);
  } else if (appEnv === 'development') {
    // Next to the data file: var/backups for the default one.
    if (dataFile !== '') backupDir = path.join(path.dirname(dataFile), 'backups');
  } else if (appEnv !== undefined) {
    problems.push({ key: 'BACKUP_DIR', reason: 'required outside development' });
  }

  if (appEnv === undefined || port === undefined || problems.length > 0) return { ok: false, problems };
  return { ok: true, settings: { appEnv, host, port, publicOrigin, trustProxy, dataFile, backupDir } };
}

// The settings files given to Node with --env-file or --env-file-if-exists,
// in either the `--flag=path` or the `--flag path` form.
export function envFileArgs(execArgv: readonly string[]): string[] {
  const flags = ['--env-file', '--env-file-if-exists'];
  const files: string[] = [];
  for (let i = 0; i < execArgv.length; i += 1) {
    const arg = execArgv[i] ?? '';
    if (flags.includes(arg)) {
      const next = execArgv[i + 1];
      if (next !== undefined) files.push(next);
      i += 1;
      continue;
    }
    const flag = flags.find((candidate) => arg.startsWith(`${candidate}=`));
    if (flag !== undefined) files.push(arg.slice(flag.length + 1));
  }
  return files;
}
