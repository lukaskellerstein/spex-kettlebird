// The stock mark in a real browser, on the shipped samples (FR-009, FR-010).
import { expect, test } from '@playwright/test';

test('every product has one visible stock mark in words', async ({ page }) => {
  await page.goto('/');
  const items = page.locator('li.product');
  const count = await items.count();
  expect(count).toBeGreaterThan(0);
  for (let i = 0; i < count; i++) {
    const mark = items.nth(i).locator('.stock');
    await expect(mark).toHaveCount(1);
    await expect(mark).toBeVisible();
    expect(['In stock', 'Out of stock']).toContain((await mark.textContent())?.trim());
  }
});

test('out-of-stock products stay in their group', async ({ page }) => {
  await page.goto('/');
  const outOfStock = page.locator('li.product', {
    has: page.locator('.stock', { hasText: 'Out of stock' }),
  });
  const count = await outOfStock.count();
  expect(count).toBeGreaterThan(0);
  for (let i = 0; i < count; i++) {
    const inGroup = await outOfStock.nth(i).evaluate((li) => li.closest('section.group') !== null);
    expect(inGroup).toBe(true);
  }
});
