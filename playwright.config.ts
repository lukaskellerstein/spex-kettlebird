import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { defineConfig, devices } from '@playwright/test';

// E2E_PORT: pick another port when 3100 is busy, for example in a second worktree.
const port = Number(process.env.E2E_PORT ?? 3100);

// A fresh data file for each run, built from the test seed. Set once in the main
// process; the workers inherit it, so they see the same file.
process.env.E2E_DB ??= path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'kettlebird-e2e-')), 'kettlebird.db');

export default defineConfig({
  testDir: 'tests/e2e',
  fullyParallel: true,
  forbidOnly: !!process.env.CI,
  reporter: 'list',
  use: {
    baseURL: `http://127.0.0.1:${port}`,
    trace: 'retain-on-failure',
  },
  projects: [{ name: 'chromium', use: { ...devices['Desktop Chrome'] } }],
  webServer: {
    command: 'node bin/kettlebird.js start',
    url: `http://127.0.0.1:${port}/`,
    reuseExistingServer: false,
    timeout: 20_000,
    stdout: 'pipe',
    env: {
      PORT: String(port),
      HOST: '127.0.0.1',
      KETTLEBIRD_DB: process.env.E2E_DB,
      KETTLEBIRD_SEED_DIR: 'tests/fixtures/seed',
    },
  },
});
