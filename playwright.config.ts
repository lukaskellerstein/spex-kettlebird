import { defineConfig, devices } from '@playwright/test';

// The store is started by e2e/global-setup.ts on a free port with a temporary database.
// Its address is passed to the tests in process.env.KETTLEBIRD_URL.
export default defineConfig({
  testDir: './e2e',
  fullyParallel: true,
  forbidOnly: !!process.env.CI,
  reporter: 'list',
  globalSetup: './e2e/global-setup.ts',
  use: {
    trace: 'retain-on-failure',
  },
  projects: [{ name: 'chromium', use: { ...devices['Desktop Chrome'] } }],
});
