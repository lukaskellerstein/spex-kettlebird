// Story 1: put a product in the basket (FR-001 to FR-005, FR-020, SC-006).
import { expect, test } from '@playwright/test';
import { addToBasket, basketCount, productCard, storedValue } from './basket-helpers.ts';

test.beforeEach(async ({ page }) => {
  await page.goto('/');
});

test('the basket link starts at 0 items, and buttons show once the script runs', async ({
  page,
}) => {
  await expect(basketCount(page)).toHaveText('0 items');
  await expect(productCard(page, 'Sencha').locator('.add-to-basket')).toBeVisible();
});

test('scenario 1, 2, 4: add Sencha, Cast-iron teapot, Sencha again', async ({ page }) => {
  await addToBasket(page, 'Sencha');
  await expect(productCard(page, 'Sencha').locator('.basket-note')).toHaveText(
    'Sencha is in your basket',
  );
  await expect(basketCount(page)).toHaveText('1 item');

  await addToBasket(page, 'Cast-iron teapot');
  await expect(productCard(page, 'Cast-iron teapot').locator('.basket-note')).toHaveText(
    'Cast-iron teapot is in your basket',
  );
  await expect(basketCount(page)).toHaveText('2 items');

  await addToBasket(page, 'Sencha');
  await expect(basketCount(page)).toHaveText('3 items');

  // One line for Sencha with amount 2, not two lines (scenario 2).
  const value = (await storedValue(page)) as { lines: { name: string; amount: number }[] };
  expect(value.lines.map((l) => [l.name, l.amount])).toEqual([
    ['Sencha', 2],
    ['Cast-iron teapot', 1],
  ]);
});

test('scenario 3: out-of-stock products show "Out of stock" and no button', async ({ page }) => {
  for (const name of ['Gyokuro', 'Porcelain cup']) {
    const card = productCard(page, name);
    await expect(card.locator('.stock')).toHaveText('Out of stock');
    await expect(card.locator('button')).toHaveCount(0);
  }
});

test('scenario 5: the page does not move after a press (FR-005)', async ({ page }) => {
  const button = productCard(page, 'Cast-iron teapot').locator('.add-to-basket');
  await button.scrollIntoViewIfNeeded();
  await page.evaluate(() => window.scrollBy(0, 37));
  const before = await page.evaluate(() => window.scrollY);
  const url = page.url();
  await addToBasket(page, 'Cast-iron teapot');
  expect(await page.evaluate(() => window.scrollY)).toBe(before);
  expect(page.url()).toBe(url);
});

test('Yixing clay teapot: the second press says there is no more, with no number (FR-020)', async ({
  page,
}) => {
  const card = productCard(page, 'Yixing clay teapot');
  await addToBasket(page, 'Yixing clay teapot');
  await expect(basketCount(page)).toHaveText('1 item');
  await card.locator('.add-to-basket').click();
  const note = card.locator('.basket-note');
  await expect(note).toHaveText('We do not have more of this in stock');
  expect(await note.textContent()).not.toMatch(/\d/);
  await expect(basketCount(page)).toHaveText('1 item');
});

test('the count changes in under 1 s (SC-006)', async ({ page }) => {
  const start = Date.now();
  await productCard(page, 'Sencha').locator('.add-to-basket').click();
  await expect(basketCount(page)).toHaveText('1 item', { timeout: 1_000 });
  expect(Date.now() - start).toBeLessThan(1_000);
});

test('localStorage holds only v, id, amount, and name', async ({ page }) => {
  await addToBasket(page, 'Sencha');
  await addToBasket(page, 'Cast-iron teapot');
  const value = (await storedValue(page)) as Record<string, unknown>;
  expect(Object.keys(value).sort()).toEqual(['lines', 'v']);
  expect(value.v).toBe(1);
  for (const line of value.lines as Record<string, unknown>[]) {
    expect(Object.keys(line).sort()).toEqual(['amount', 'id', 'name']);
  }
});
