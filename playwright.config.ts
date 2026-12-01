import { defineConfig, devices } from '@playwright/test';

// The browser tests start their own store, with a fresh in-memory database.
// Port 4310 keeps clear of a store that runs on the usual port 3000.
const PORT = Number(process.env['E2E_PORT'] ?? 4310);

export default defineConfig({
  testDir: 'tests/e2e',
  fullyParallel: true,
  forbidOnly: !!process.env['CI'],
  reporter: process.env['CI'] ? 'line' : 'list',
  use: {
    baseURL: `http://127.0.0.1:${PORT}`,
    trace: 'retain-on-failure',
  },
  projects: [
    { name: 'desktop', use: { ...devices['Desktop Chrome'] } },
    { name: 'mobile', use: { ...devices['Pixel 7'] } },
  ],
  webServer: {
    command: 'node src/server.ts',
    url: `http://127.0.0.1:${PORT}/`,
    env: { PORT: String(PORT), KETTLEBIRD_DB: ':memory:' },
    reuseExistingServer: false,
    stdout: 'pipe',
  },
});
