import { test as base, expect } from '@playwright/test';

// The store front, as a visitor sees it. The store runs with the seed products.

const GROUPS = ['Green tea', 'Black tea', 'Oolong tea', 'Herbal tea', 'Teapots and cups'];

/** Every test fails if the browser logs an error or a warning (a CSP block, a broken photo). */
const test = base.extend<{ consoleProblems: string[] }>({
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

test.beforeEach(async ({ page }) => {
  await page.goto('/');
});

test('a visitor sees the teas grouped by kind, then teapots and cups', async ({ page }) => {
  await expect(page).toHaveTitle('Kettlebird');
  await expect(page.getByRole('heading', { level: 2 })).toHaveText(GROUPS);
  await expect(page.getByRole('navigation', { name: 'Groups' }).getByRole('link')).toHaveText(GROUPS);
});

test('each product shows a photo, a short text, a price and the stock', async ({ page }) => {
  const cards = page.locator('[data-product]');
  await expect(cards).toHaveCount(15);

  for (const card of await cards.all()) {
    const photo = card.getByRole('img');
    await photo.scrollIntoViewIfNeeded();
    await expect(photo).toHaveAttribute('alt', /\S/);
    await expect
      .poll(() => photo.evaluate((img: HTMLImageElement) => img.complete && img.naturalWidth > 0))
      .toBe(true);
    await expect(card.getByRole('heading', { level: 3 })).not.toBeEmpty();
    await expect(card.locator('.product-text')).not.toBeEmpty();
    // Czech format, for example "189 Kč" or "1 490 Kč".
    await expect(card.locator('.price')).toHaveText(/^\d{1,3}(\s\d{3})*\sKč$/);
    await expect(card.locator('.stock')).toHaveText(/^(In stock|Out of stock)$/);
  }
});

test('a tea that is not in stock stays on the page, marked "Out of stock"', async ({ page }) => {
  const green = page.getByRole('region', { name: 'Green tea' });
  const gunpowder = green.getByRole('listitem').filter({ hasText: 'Gunpowder' });
  await expect(gunpowder).toBeVisible();
  await expect(gunpowder.locator('.stock')).toHaveText('Out of stock');
  await expect(gunpowder.locator('.price')).toHaveText(/^149\sKč$/);

  const sencha = green.getByRole('listitem').filter({ hasText: 'Sencha' });
  await expect(sencha.locator('.stock')).toHaveText('In stock');
});

test('a group link jumps to its group', async ({ page }) => {
  await page.getByRole('link', { name: 'Herbal tea' }).click();
  await expect(page).toHaveURL(/#herbal$/);
  await expect(page.getByRole('heading', { name: 'Herbal tea' })).toBeInViewport();
});

test('the page fits the screen, with no sideways scroll', async ({ page }) => {
  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
  );
  expect(overflow).toBeLessThanOrEqual(0);
});

test('an unknown page says so, and links back to the store', async ({ page, consoleProblems }) => {
  const res = await page.goto('/no-such-page');
  expect(res?.status()).toBe(404);
  // The browser logs the 404 itself. That one is expected here.
  consoleProblems.splice(0);
  await expect(page.getByRole('heading', { name: 'We cannot find this page' })).toBeVisible();
  await page.getByRole('link', { name: 'See all our teas' }).click();
  await expect(page.getByRole('heading', { level: 2 }).first()).toHaveText('Green tea');
});
