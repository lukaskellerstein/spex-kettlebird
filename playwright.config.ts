import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { defineConfig, devices } from '@playwright/test';

// The browser tests run their own store on port 3100, with a new data folder
// that gets the real sample data. They never touch the owners' data/.
// The ??= keeps one folder for the runner and its workers.
const dataDir = (process.env.KETTLEBIRD_E2E_DIR ??= mkdtempSync(join(tmpdir(), 'kettlebird-e2e-')));

export default defineConfig({
  testDir: 'tests/e2e',
  forbidOnly: true,
  reporter: 'list',
  use: {
    baseURL: 'http://127.0.0.1:3100',
  },
  projects: [{ name: 'chromium', use: { ...devices['Desktop Chrome'] } }],
  webServer: {
    command: 'node src/server.ts',
    url: 'http://127.0.0.1:3100',
    reuseExistingServer: false,
    env: {
      PORT: '3100',
      KETTLEBIRD_DATA_DIR: dataDir,
    },
  },
});
