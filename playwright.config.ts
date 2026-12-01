import { defineConfig, devices } from '@playwright/test';

const port = Number(process.env.E2E_PORT || 4391);

export default defineConfig({
  testDir: 'e2e',
  fullyParallel: true,
  forbidOnly: Boolean(process.env.CI),
  reporter: 'list',
  use: {
    baseURL: `http://127.0.0.1:${port}`,
  },
  projects: [
    { name: 'desktop', use: { ...devices['Desktop Chrome'] } },
    { name: 'phone', use: { ...devices['Pixel 7'] } },
  ],
  webServer: {
    command: 'node src/server.ts',
    url: `http://127.0.0.1:${port}/`,
    // A throwaway store with the sample teas, so the test never touches data/.
    env: { PORT: String(port), KETTLEBIRD_DB: ':memory:' },
    reuseExistingServer: false,
  },
});
