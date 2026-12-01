import { defineConfig } from "@playwright/test";

// Acceptance tests live in tests/acceptance. spex runs them with
// `npx playwright test --grep "<test names>"`.
export default defineConfig({
  testDir: "./tests/acceptance",
  reporter: "list",
  use: {
    baseURL: process.env.BASE_URL,
  },
});
