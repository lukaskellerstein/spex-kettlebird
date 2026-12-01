import os from 'node:os';
import path from 'node:path';
import { defineConfig } from '@playwright/test';

// Not 4545, so a store that already runs on this computer does not clash.
const E2E_PORT = process.env.E2E_PORT ?? '4546';
const baseURL = `http://localhost:${E2E_PORT}`;

// A fresh data file for every run, so the store loads the shipped samples.
const dbPath = path.join(os.tmpdir(), `kettlebird-e2e-${Date.now()}`, 'kettlebird.db');

const sizes = [360, 1280] as const;
const browsers = ['chromium', 'webkit'] as const;

export default defineConfig({
  testDir: 'tests/e2e',
  fullyParallel: true,
  forbidOnly: Boolean(process.env.CI),
  reporter: 'list',
  use: {
    baseURL,
  },
  projects: browsers.flatMap((browserName) =>
    sizes.map((width) => ({
      name: `${browserName}-${width}`,
      use: { browserName, viewport: { width, height: 800 } },
    })),
  ),
  webServer: {
    command: 'node bin/start.mjs',
    // Playwright does not accept a 404 as "ready", so check a file that exists.
    url: `${baseURL}/static/styles.css`,
    reuseExistingServer: false,
    timeout: 60_000,
    env: {
      PORT: E2E_PORT,
      KETTLEBIRD_DB: dbPath,
    },
  },
});
