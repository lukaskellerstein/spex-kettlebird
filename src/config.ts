// The store's settings (contracts/operator.md → Settings).
// Every setting has a default. The owners never set them.
import path from 'node:path';

export type Config = {
  /** Port to listen on. */
  port: number;
  /** Address to listen on. */
  host: string;
  /** Absolute path of the data file. */
  dbPath: string;
  /** Absolute path of the folder with products.json and photos/. */
  samplesDir: string;
  /** The address that the messages show, for example http://localhost:4545. */
  url: string;
  /** The data file path for messages: relative to the store folder when inside it. */
  dbLabel: string;
  /** The samples folder path for messages: relative to the store folder when inside it. */
  samplesLabel: string;
};

const DEFAULTS = {
  PORT: '4545',
  HOST: '127.0.0.1',
  KETTLEBIRD_DB: 'data/kettlebird.db',
  KETTLEBIRD_SAMPLES: 'samples',
} as const;

/** Reads the settings. The working folder is always the store folder (bin/start.mjs). */
export function readConfig(env: NodeJS.ProcessEnv = process.env): Config {
  const storeDir = process.cwd();
  const portText = env.PORT || DEFAULTS.PORT;
  const port = Number(portText);
  if (!/^[0-9]+$/.test(portText) || port < 1 || port > 65_535) {
    throw new Error(`PORT must be a whole number from 1 to 65535, not "${portText}".`);
  }
  const host = env.HOST || DEFAULTS.HOST;
  const dbPath = path.resolve(storeDir, env.KETTLEBIRD_DB || DEFAULTS.KETTLEBIRD_DB);
  const samplesDir = path.resolve(storeDir, env.KETTLEBIRD_SAMPLES || DEFAULTS.KETTLEBIRD_SAMPLES);
  return {
    port,
    host,
    dbPath,
    samplesDir,
    url: `http://localhost:${port}`,
    dbLabel: label(storeDir, dbPath),
    samplesLabel: label(storeDir, samplesDir),
  };
}

function label(storeDir: string, target: string): string {
  const relative = path.relative(storeDir, target);
  if (relative === '' || relative.startsWith('..') || path.isAbsolute(relative)) {
    return target;
  }
  return relative;
}
