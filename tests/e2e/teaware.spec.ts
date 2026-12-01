// Teapots and cups in a real browser, on the shipped samples (user story 4).
import { expect, test } from '@playwright/test';

test('"Teapots and cups" is the last group, right after "Herbal tea"', async ({ page }) => {
  await page.goto('/');
  const shown = await page.locator('h2').allTextContents();
  expect(shown.at(-1)).toBe('Teapots and cups');
  expect(shown.at(-2)).toBe('Herbal tea');
});

test('each teapot and cup has a price for one item and a stock mark', async ({ page }) => {
  await page.goto('/');
  const items = page.locator('section[aria-labelledby="group-teaware"] li.product');
  const count = await items.count();
  expect(count).toBeGreaterThanOrEqual(2);
  for (let i = 0; i < count; i++) {
    const item = items.nth(i);
    expect((await item.locator('.price').textContent())?.trim()).toMatch(/Kč each$/);
    await expect(item.locator('.stock')).toHaveText(/^(In stock|Out of stock)$/);
  }
});
