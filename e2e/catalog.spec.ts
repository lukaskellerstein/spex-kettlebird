import { test as base, expect } from '@playwright/test';
import { KINDS } from '../src/catalog.ts';
import { paths } from '../src/config.ts';
import { formatPrice } from '../src/money.ts';
import { loadSeed } from '../src/seed.ts';

// The server runs on a new in-memory store, so it holds exactly the sample catalog.
const items = loadSeed(paths.seed);

/** Fails a test on any browser console error, for example a CSP block. */
const test = base.extend<{ consoleErrors: string[] }>({
  consoleErrors: [
    async ({ page }, use) => {
      const errors: string[] = [];
      page.on('console', (message) => {
        if (message.type() === 'error') errors.push(message.text());
      });
      page.on('pageerror', (error) => errors.push(error.message));
      await use(errors);
      expect(errors, 'browser console errors').toEqual([]);
    },
    { auto: true },
  ],
});

test.beforeEach(async ({ page }) => {
  await page.goto('/');
});

test('the groups come in store order: green, black, oolong, herbal, then teapots and cups', async ({ page }) => {
  await expect(page.getByRole('heading', { level: 2 })).toHaveText(KINDS.map((kind) => kind.title));
});

test('every item shows its photo, text, price and stock, in its own group', async ({ page }) => {
  for (const it of items) {
    const title = KINDS.find((kind) => kind.id === it.kind)?.title ?? '';
    const card = page
      .getByRole('region', { name: title })
      .getByRole('listitem')
      .filter({ has: page.getByRole('heading', { name: it.name, exact: true }) });

    await expect(card, it.name).toHaveCount(1);
    await expect(card.locator('.description')).toHaveText(it.description);
    await expect(card.locator('.price')).toHaveText(formatPrice(it.priceCents));
    await expect(card.locator('.stock')).toHaveText(it.stock > 0 ? 'In stock' : 'Out of stock');

    const photo = card.getByRole('img', { name: it.name });
    await photo.scrollIntoViewIfNeeded();
    await expect(photo).toHaveJSProperty('complete', true);
    await expect(photo).toHaveJSProperty('naturalWidth', 400);
  }
});

test('a tea that is out of stock stays on the page, marked, after the teas in stock', async ({ page }) => {
  const green = page.getByRole('region', { name: 'Green tea' });
  await expect(green.getByRole('heading', { level: 3 })).toHaveText(['Sencha', 'Dragon Well']);
  const dragonWell = green.getByRole('listitem').filter({ hasText: 'Dragon Well' });
  await expect(dragonWell).toBeVisible();
  await expect(dragonWell.getByText('Out of stock')).toBeVisible();
});

test('a link at the top jumps to its group', async ({ page }) => {
  await page.getByRole('navigation', { name: 'Kinds of tea' }).getByRole('link', { name: 'Teapots and cups' }).click();
  await expect(page).toHaveURL(/#teaware$/);
  await expect(page.getByRole('heading', { name: 'Teapots and cups', level: 2 })).toBeInViewport();
});

test('an unknown page says so and links back to the store', async ({ page, consoleErrors }) => {
  const res = await page.goto('/no-such-page');
  expect(res?.status()).toBe(404);
  // The browser logs the 404 itself. That one is expected.
  expect(consoleErrors).toEqual([expect.stringMatching(/404/)]);
  consoleErrors.length = 0;

  await page.getByRole('link', { name: 'Go to the store' }).click();
  await expect(page.getByRole('heading', { name: 'Kettlebird', level: 1 })).toBeVisible();
});
