// Spec store-catalog, in a real browser, on the test seed
// (tests/fixtures/seed: no oolong products, "Gyokuro" out of stock, "Clay
// teapot" with no photo, a herbal text with markup).

import { expect, test, type Locator, type Page } from '@playwright/test';

const NBSP = ' ';

const card = (page: Page, name: string): Locator => page.getByRole('article', { name, exact: true });

async function textOf(locator: Locator): Promise<string> {
  return (await locator.textContent()) ?? '';
}

test('the store opens at / with the Kettlebird heading and title', async ({ page }) => {
  const res = await page.goto('/');
  expect(res?.status()).toBe(200);
  await expect(page).toHaveTitle(/Kettlebird/);
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Kettlebird');
  // The styles loaded: the product list is a grid.
  expect(await page.locator('.products').first().evaluate((el) => getComputedStyle(el).display)).toBe('grid');
});

test('the groups show in the fixed order, with no empty "Oolong tea" group', async ({ page }) => {
  await page.goto('/');
  await expect(page.getByRole('heading', { level: 2 })).toHaveText([
    'Green tea',
    'Black tea',
    'Herbal tea',
    'Teapots and cups',
  ]);
});

test('inside "Green tea", "Gyokuro" shows before "sencha", and "sencha" is in no other group', async ({ page }) => {
  await page.goto('/');
  const green = page.getByRole('region', { name: 'Green tea' });
  await expect(green.getByRole('heading', { level: 3 })).toHaveText(['Gyokuro', 'sencha']);
  await expect(page.getByRole('heading', { level: 3, name: 'sencha', exact: true })).toHaveCount(1);
});

test('the "sencha" card shows photo, name, text, price and "In stock"', async ({ page }) => {
  await page.goto('/');
  const sencha = card(page, 'sencha');
  await expect(sencha.getByRole('img', { name: 'sencha' })).toBeVisible();
  await expect(sencha.getByRole('heading', { level: 3 })).toHaveText('sencha');
  await expect(sencha.locator('.product-text')).toHaveText('A fresh, grassy green tea from Japan.');
  expect(await textOf(sencha.locator('.price'))).toBe(`189${NBSP}Kč`);
  await expect(sencha.locator('.stock')).toHaveText('In stock');
  expect(await textOf(sencha)).not.toContain('5 ');
});

test('"Gyokuro" shows "Out of stock"', async ({ page }) => {
  await page.goto('/');
  await expect(card(page, 'Gyokuro').locator('.stock')).toHaveText('Out of stock');
});

test('"Clay teapot" shows the placeholder with its name, and "1 290 Kč" on one line', async ({ page }) => {
  await page.goto('/');
  const teapot = card(page, 'Clay teapot');
  const photo = teapot.getByRole('img', { name: 'Clay teapot' });
  await expect(photo).toHaveAttribute('src', '/static/placeholder.svg');
  const price = teapot.locator('.price');
  expect(await textOf(price)).toBe(`1${NBSP}290${NBSP}Kč`);
  expect(await price.evaluate((el) => el.getClientRects().length)).toBe(1);
});

test('markup in a product text shows as written, and no script runs', async ({ page }) => {
  const dialogs: string[] = [];
  page.on('dialog', async (dialog) => {
    dialogs.push(dialog.message());
    await dialog.dismiss();
  });
  await page.goto('/');
  const text = card(page, 'Chamomile').locator('.product-text');
  await expect(text).toHaveText('<b>Bold</b> <script>alert(1)</script>');
  await expect(text.locator('b, script')).toHaveCount(0);
  await page.waitForTimeout(300);
  expect(dialogs).toEqual([]);
});

test.describe('on a phone, 360 px wide', () => {
  test.use({ viewport: { width: 360, height: 780 } });

  test('the page is not wider than the window, and each card shows all its parts', async ({ page }) => {
    await page.goto('/');
    const widths = await page.evaluate(() => ({
      scroll: document.documentElement.scrollWidth,
      window: window.innerWidth,
    }));
    expect(widths.scroll).toBeLessThanOrEqual(widths.window);

    const cards = page.getByRole('article');
    const count = await cards.count();
    expect(count).toBe(6);
    for (let i = 0; i < count; i++) {
      const c = cards.nth(i);
      await c.scrollIntoViewIfNeeded();
      for (const part of ['.product-photo', '.product-name', '.product-text', '.price', '.stock']) {
        const box = await c.locator(part).boundingBox();
        expect(box, `${part} of card ${i}`).not.toBeNull();
        expect(box!.width, `${part} of card ${i}`).toBeGreaterThan(0);
        expect(box!.x, `${part} of card ${i}`).toBeGreaterThanOrEqual(0);
        expect(box!.x + box!.width, `${part} of card ${i}`).toBeLessThanOrEqual(360);
      }
    }
  });
});

test('every request goes to the store itself, and every photo loads', async ({ page, baseURL }) => {
  const origins = new Set<string>();
  page.on('request', (req) => {
    const url = new URL(req.url());
    if (url.protocol !== 'data:') origins.add(url.origin);
  });
  await page.goto('/');
  const photos = page.locator('img.product-photo');
  const count = await photos.count();
  expect(count).toBe(6);
  for (let i = 0; i < count; i++) {
    const img = photos.nth(i);
    await img.scrollIntoViewIfNeeded();
    await expect.poll(() => img.evaluate((el: HTMLImageElement) => el.complete && el.naturalWidth)).toBeGreaterThan(0);
  }
  expect([...origins]).toEqual([new URL(baseURL!).origin]);
});
