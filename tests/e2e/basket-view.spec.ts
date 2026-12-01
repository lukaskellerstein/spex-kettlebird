// Story 2: see what is in the basket (FR-006 to FR-016, SC-007).
import { expect, test } from '@playwright/test';
import {
  addToBasket,
  basketCount,
  basketLine,
  kc,
  openBasket,
  sampleIds,
  storeBasket,
} from './basket-helpers.ts';

let ids: Record<string, number>;

test.beforeEach(async ({ page }) => {
  ids = await sampleIds(page);
});

test('scenario 1: one line with photo, name, price, amount, line price', async ({ page }) => {
  await storeBasket(page, [{ id: ids.Sencha ?? 0, amount: 2, name: 'Sencha' }]);
  await openBasket(page);
  const line = basketLine(page, 'Sencha');
  await expect(line).toHaveCount(1);
  const img = line.locator('img');
  await expect(img).toHaveAttribute('alt', 'Sencha');
  await expect
    .poll(() => img.evaluate((el) => (el as HTMLImageElement).naturalWidth))
    .toBeGreaterThan(0);
  await expect(line.locator('.price')).toHaveText(`${kc(189)} for 100 g`);
  await expect(line.locator('.amount-input')).toHaveValue('2');
  await expect(line.locator('.line-price')).toHaveText(kc(378));
  await expect(basketCount(page)).toHaveText('2 items');
});

test('scenario 2, 3: lines in added order, total, and shipping note', async ({ page }) => {
  await page.goto('/');
  await addToBasket(page, 'Sencha');
  await addToBasket(page, 'Cast-iron teapot');
  await addToBasket(page, 'Sencha');
  await page.locator('.basket-link').click();
  await expect(page).toHaveURL(/\/basket$/);
  await expect(page.locator('li.basket-line h3')).toHaveText(['Sencha', 'Cast-iron teapot']);
  await expect(basketLine(page, 'Cast-iron teapot').locator('.line-price')).toHaveText(kc(1290));
  await expect(page.locator('.total-price')).toHaveText(kc(1668));
  await expect(page.locator('.shipping-note')).toHaveText(
    'Shipping is not in the total. It comes at the checkout.',
  );
});

test('scenario 4: an empty basket says so, with a link back to the store', async ({ page }) => {
  await openBasket(page);
  await expect(page.locator('#basket-area')).toHaveText('Your basket is empty');
  await expect(page.getByRole('link', { name: 'Back to the store' })).toHaveAttribute('href', '/');
  await expect(basketCount(page)).toHaveText('0 items');
});

test('scenario 5: no sideways scroll (FR-015, SC-007)', async ({ page }) => {
  await storeBasket(page, [
    { id: ids.Sencha ?? 0, amount: 2, name: 'Sencha' },
    { id: ids['Yixing clay teapot'] ?? 0, amount: 1, name: 'Yixing clay teapot' },
    { id: ids.Gyokuro ?? 0, amount: 1, name: 'Gyokuro' },
  ]);
  await openBasket(page);
  await expect(page.locator('li.basket-line')).toHaveCount(3);
  const sizes = await page.evaluate(() => ({
    scrollWidth: document.documentElement.scrollWidth,
    innerWidth: window.innerWidth,
  }));
  expect(sizes.scrollWidth).toBeLessThanOrEqual(sizes.innerWidth);
});

test('scenario 6: the back link keeps the basket', async ({ page }) => {
  await storeBasket(page, [{ id: ids.Sencha ?? 0, amount: 2, name: 'Sencha' }]);
  await openBasket(page);
  await page.getByRole('link', { name: 'Back to the store' }).click();
  await expect(page).toHaveURL(/\/$/);
  await expect(basketCount(page)).toHaveText('2 items');
});

test('the basket page has no checkout, payment, or login link (FR-016)', async ({ page }) => {
  await storeBasket(page, [{ id: ids.Sencha ?? 0, amount: 1, name: 'Sencha' }]);
  await openBasket(page);
  await expect(page.locator('form')).toHaveCount(0);
  const links = await page.locator('a').allTextContents();
  for (const text of links) expect(text).not.toMatch(/checkout|payment|log ?in/i);
});

test('buttons are at least 44 × 44 px', async ({ page }) => {
  await storeBasket(page, [{ id: ids.Sencha ?? 0, amount: 2, name: 'Sencha' }]);
  await openBasket(page);
  for (const box of await page
    .locator('li.basket-line button, li.basket-line input')
    .evaluateAll((els) => els.map((el) => el.getBoundingClientRect().toJSON()))) {
    expect(box.width).toBeGreaterThanOrEqual(44);
    expect(box.height).toBeGreaterThanOrEqual(44);
  }
});
