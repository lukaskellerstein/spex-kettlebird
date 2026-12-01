// The only code that reads process.env (AD-20). Every key it reads is listed in
// settings.example.env, and changes in the same commit as this file.

import path from 'node:path';

export type AppEnv = 'development' | 'test' | 'production';

export type SettingsKey = 'APP_ENV' | 'HOST' | 'PORT' | 'DATA_FILE';

export type Settings = {
  appEnv: AppEnv;
  host: string;
  port: number;
  dataFile: string;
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

export function loadSettings(env: SettingsEnv = process.env): SettingsResult {
  // Read every key up front, so the set of keys read never depends on the values.
  const rawAppEnv = env.APP_ENV;
  const rawHost = env.HOST;
  const rawPort = env.PORT;
  const rawDataFile = env.DATA_FILE;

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

  let port = 3000;
  if (isSet(rawPort)) {
    const parsed = /^\d{1,5}$/.test(rawPort) ? Number(rawPort) : Number.NaN;
    if (Number.isInteger(parsed) && parsed >= 0 && parsed <= 65535) {
      port = parsed;
    } else {
      problems.push({ key: 'PORT', reason: 'must be digits only, 0 to 65535' });
    }
  }

  let dataFile = '';
  if (isSet(rawDataFile)) {
    dataFile = path.resolve(rawDataFile);
  } else if (appEnv === 'development') {
    dataFile = devDataFile;
  } else if (appEnv !== undefined) {
    problems.push({ key: 'DATA_FILE', reason: 'required outside development' });
  }

  if (appEnv === undefined || problems.length > 0) return { ok: false, problems };
  return { ok: true, settings: { appEnv, host, port, dataFile } };
}
