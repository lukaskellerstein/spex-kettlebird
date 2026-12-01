import { test as base, expect } from '@playwright/test';

/** Every test fails if the browser logs an error or a warning (a CSP block, a broken photo). */
export const test = base.extend<{ consoleProblems: string[] }>({
  consoleProblems: [
    async ({ page }, use) => {
      const problems: string[] = [];
      page.on('console', (message) => {
        if (['error', 'warning'].includes(message.type())) problems.push(message.text());
      });
      page.on('pageerror', (error) => problems.push(error.message));
      await use(problems);
      expect(problems, 'browser console errors and warnings').toEqual([]);
    },
    { auto: true },
  ],
});

export { expect };
