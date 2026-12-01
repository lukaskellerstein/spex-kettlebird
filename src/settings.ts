// The settings of a start (contracts/start.md, D2): the store folder, and the port, the
// data file and the photos folder from PORT and DATA_FILE.

import { resolve } from "node:path";

// The folder of package.json: every relative path is resolved from it, never from the
// working folder of the process (D2).
export const STORE_DIR: string = resolve(import.meta.dirname, "..");

export interface Settings {
  port: number;
  dataFile: string;
  photosDir: string;
}

const DEFAULT_PORT = 3000;
const DEFAULT_DATA_FILE = "data/kettlebird.db";

// PORT unset or empty: 3000. Any other value must be a whole number from 1 to 65535.
function readPort(value: string | undefined): number {
  if (value === undefined || value === "") return DEFAULT_PORT;
  if (/^[0-9]+$/.test(value)) {
    const port = Number(value);
    if (port >= 1 && port <= 65535) return port;
  }
  throw new Error(`PORT must be a whole number from 1 to 65535, not "${value}"`);
}

// Throws an Error whose message names PORT when PORT is not a valid port.
export function readSettings(env: Record<string, string | undefined>): Settings {
  const dataFile = env.DATA_FILE === undefined || env.DATA_FILE === "" ? DEFAULT_DATA_FILE : env.DATA_FILE;
  return {
    port: readPort(env.PORT),
    dataFile: resolve(STORE_DIR, dataFile),
    photosDir: resolve(STORE_DIR, "public", "photos"),
  };
}
