import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

export interface Config {
  port: number;
  host: string;
  dataDir: string;
  seedDir: string;
  publicDir: string;
}

// Paths come from where the code lives, not from the folder the command
// was started in.
const repoRoot = fileURLToPath(new URL('..', import.meta.url));

function readPort(value: string | undefined): number {
  if (value === undefined) return 3000;
  const port = Number(value);
  if (!/^\d+$/.test(value) || port < 1 || port > 65535) {
    throw new Error(`PORT must be a number from 1 to 65535, got "${value}"`);
  }
  return port;
}

export function readConfig(env: NodeJS.ProcessEnv): Config {
  return {
    port: readPort(env.PORT),
    host: env.HOST ?? '127.0.0.1',
    dataDir: env.KETTLEBIRD_DATA_DIR ?? join(repoRoot, 'data'),
    seedDir: join(repoRoot, 'seed'),
    publicDir: join(repoRoot, 'public'),
  };
}
