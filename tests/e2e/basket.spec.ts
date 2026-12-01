import { expect, test } from '@playwright/test';
import type { Locator, Page } from '@playwright/test';

// Each test gets a new browser context, so it starts with an empty basket.
// Sample data: sencha-kagoshima 220 Kč (stock 12), litinova-konvice
// 1 290 Kč (stock 3), gyokuro out of stock.

async function amountInBasket(card: Locator): Promise<number> {
  if ((await card.locator('.in-basket').count()) === 0) return 0;
  return Number((await card.locator('.in-basket').innerText()).match(/\d+/)![0]);
}

// Clicks the card's "Do košíku" button, and waits for the new count after
// every click, so the next click hits the new page.
async function add(page: Page, slug: string, times: number): Promise<void> {
  const card = page.locator(`#${slug}`);
  for (let i = 0; i < times; i++) {
    const before = await amountInBasket(card);
    await card.getByRole('button', { name: 'Do košíku' }).click();
    await expect(card.locator('.in-basket')).toHaveText(new RegExp(`^V košíku: ${before + 1}\\s+ks`));
  }
}

async function fillBasket(page: Page): Promise<void> {
  await page.goto('/');
  await add(page, 'sencha-kagoshima', 2);
  await add(page, 'litinova-konvice', 1);
}

test('add from the store page', async ({ page }) => {
  await fillBasket(page);
  await expect(page).toHaveURL(/\/#litinova-konvice$/);
  await expect(page.locator('#litinova-konvice')).toBeInViewport();
  await expect(page.locator('#sencha-kagoshima .in-basket')).toHaveText('V košíku: 2 ks');
  await expect(page.locator('#litinova-konvice .in-basket')).toHaveText('V košíku: 1 ks');
  await expect(page.getByRole('link', { name: 'Košík (3)' })).toBeVisible();
  await expect(page.locator('nav a')).toHaveCount(5);
});

test('an item out of stock has no button', async ({ page }) => {
  await page.goto('/');
  await expect(page.locator('#gyokuro').getByRole('button', { name: 'Do košíku' })).toHaveCount(0);
});

test('the basket page', async ({ page }) => {
  await fillBasket(page);
  await page.getByRole('link', { name: 'Košík (3)' }).click();
  await expect(page).toHaveURL(/\/kosik$/);
  await expect(page.locator('.basket-line')).toHaveCount(2);
  await expect(page.locator('.line-total')).toHaveText(['440 Kč', '1 290 Kč']);
  await expect(page.locator('.basket-total')).toContainText('Celkem bez dopravy');
  await expect(page.locator('.basket-total')).toContainText('1 730 Kč');
});

test('change and remove', async ({ page }) => {
  await fillBasket(page);
  await page.goto('/kosik');
  const sencha = page.locator('[data-slug="sencha-kagoshima"]');
  const konvice = page.locator('[data-slug="litinova-konvice"]');

  await sencha.getByLabel('Množství').fill('3');
  await sencha.getByRole('button', { name: 'Změnit' }).click();
  await expect(page.locator('.basket-total')).toContainText('1 950 Kč');

  await konvice.getByLabel('Množství').fill('0');
  await konvice.getByRole('button', { name: 'Změnit' }).click();
  await expect(page.locator('.basket-line')).toHaveCount(1);
  await expect(page.locator('.basket-total')).toContainText('660 Kč');

  await sencha.getByRole('button', { name: 'Odebrat' }).click();
  await expect(page.getByText('Košík je prázdný.')).toBeVisible();
  await expect(page.getByRole('link', { name: 'Košík (0)' })).toBeVisible();
});

test('up to the stock', async ({ page }) => {
  await page.goto('/');
  await add(page, 'litinova-konvice', 3);
  const card = page.locator('#litinova-konvice');
  await expect(card.getByRole('button', { name: 'Do košíku' })).toBeDisabled();
  await expect(card.locator('.in-basket')).toHaveText('V košíku: 3 ks · víc nemáme');
  await page.goto('/kosik');
  await expect(page.locator('[data-slug="litinova-konvice"] .line-note')).toHaveText('Máme jen 3 ks.');
});

test('the basket lasts 2 hours', async ({ page, context }) => {
  await page.goto('/');
  await add(page, 'sencha-kagoshima', 1);
  const cookie = (await context.cookies()).find((c) => c.name === 'basket');
  expect(cookie).toBeDefined();
  expect(cookie!.httpOnly).toBe(true);
  expect(cookie!.sameSite).toBe('Lax');
  expect(Math.abs(cookie!.expires - (Date.now() / 1000 + 7200))).toBeLessThan(60);
});

test('the basket page fits a phone', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await fillBasket(page);
  await page.goto('/kosik');
  await expect(page.locator('.basket-line')).toHaveCount(2);
  const width = await page.evaluate(() => document.documentElement.scrollWidth);
  expect(width).toBeLessThanOrEqual(390);
});
