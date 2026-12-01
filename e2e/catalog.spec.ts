import { expect, test } from '@playwright/test';

const url = (): string => {
  const value = process.env.KETTLEBIRD_URL;
  if (!value) throw new Error('KETTLEBIRD_URL is not set; run through `npm run test:e2e`.');
  return value;
};

test('home page shows the five groups in order', async ({ page }) => {
  await page.goto(url());
  await expect(page).toHaveTitle(/Kettlebird/);
  await expect(page.locator('section.group h2')).toHaveText([
    'Green',
    'Black',
    'Oolong',
    'Herbal',
    'Teapots and cups',
  ]);
});

test('a tea shows photo, name, text, price in Kč and stock', async ({ page }) => {
  await page.goto(url());
  const tea = page.locator('li.product', { has: page.getByRole('heading', { name: 'Dragon Well' }) });
  await expect(tea).toHaveCount(1);

  const green = page.locator('section.group[data-kind="green"]');
  await expect(green.locator('li.product', { hasText: 'Dragon Well' })).toHaveCount(1);

  const img = tea.getByRole('img', { name: 'Dragon Well' });
  await expect(img).toBeVisible();
  // The photo actually loaded (not a broken image).
  expect(await img.evaluate((el: HTMLImageElement) => el.complete && el.naturalWidth > 0)).toBe(true);

  await expect(tea.locator('.description')).toHaveText(/Hangzhou/);
  await expect(tea.locator('.price')).toHaveText(/^450\s+Kč$/);
  await expect(tea.locator('.stock')).toHaveText('In stock');
});

test('every product has a photo, a name, a text, a price ending in Kč and a stock label', async ({ page }) => {
  await page.goto(url());
  const products = page.locator('li.product');
  const count = await products.count();
  expect(count).toBeGreaterThanOrEqual(10);
  for (let i = 0; i < count; i++) {
    const p = products.nth(i);
    await expect(p.locator('img')).toHaveAttribute('src', /^\/images\/.+\.svg$/);
    await expect(p.locator('h3')).not.toBeEmpty();
    await expect(p.locator('.description')).not.toBeEmpty();
    await expect(p.locator('.price')).toHaveText(/Kč$/);
    await expect(p.locator('.stock')).toHaveText(/^(In stock|Out of stock)$/);
  }
});

test('an out-of-stock product stays in its group, marked "Out of stock"', async ({ page }) => {
  await page.goto(url());
  const oolong = page.locator('section.group[data-kind="oolong"]');
  const soldOut = oolong.locator('li.product', { hasText: 'Oriental Beauty' });
  await expect(soldOut).toBeVisible();
  await expect(soldOut.locator('.stock')).toHaveText('Out of stock');
});

test('unknown page is a 404', async ({ page }) => {
  const response = await page.goto(`${url()}/nope`);
  expect(response?.status()).toBe(404);
  await expect(page.getByRole('heading', { name: 'Page not found' })).toBeVisible();
});
