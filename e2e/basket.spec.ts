import type { Page } from '@playwright/test';
import { formatPrice } from '../src/money.ts';
import { expect, test } from './fixtures.ts';

// The server runs on the sample catalog. Each test has its own browser, so its own basket.

const card = (page: Page, name: string) =>
  page.getByRole('listitem').filter({ has: page.getByRole('heading', { name, exact: true, level: 3 }) });

const line = (page: Page, name: string) =>
  page.getByRole('listitem').filter({ has: page.getByRole('heading', { name, exact: true, level: 2 }) });

async function add(page: Page, name: string): Promise<void> {
  await card(page, name).getByRole('button', { name: `Add to basket: ${name}`, exact: true }).click();
}

test.beforeEach(async ({ page }) => {
  await page.goto('/');
});

test('a visitor puts teas and a cup in the basket, and sees them with the total', async ({ page }) => {
  const basketLink = page.getByRole('link', { name: /^Basket/ });
  await expect(basketLink).toHaveText('Basket');

  await add(page, 'Sencha');
  await expect(card(page, 'Sencha').getByText('1 in your basket')).toBeVisible();
  await add(page, 'Sencha');
  await expect(card(page, 'Sencha').getByText('2 in your basket')).toBeVisible();
  await add(page, 'Porcelain cup');
  await expect(card(page, 'Porcelain cup').getByText('1 in your basket')).toBeVisible();
  await expect(basketLink).toHaveText('Basket (3)');

  await basketLink.click();
  await expect(page).toHaveURL(/\/basket$/);
  await expect(page.getByRole('heading', { name: 'Your basket', level: 1 })).toBeVisible();
  await expect(page.getByRole('heading', { level: 2 })).toHaveText(['Sencha', 'Porcelain cup']);
  await expect(line(page, 'Sencha').getByRole('spinbutton', { name: 'Amount of Sencha' })).toHaveValue('2');
  await expect(line(page, 'Sencha').locator('.line-total')).toHaveText(formatPrice(2 * 18900));
  await expect(line(page, 'Porcelain cup').locator('.line-total')).toHaveText(formatPrice(22000));
  await expect(page.locator('.total strong')).toHaveText(formatPrice(2 * 18900 + 22000));
  await expect(page.getByText('Shipping is not in this total.')).toBeVisible();
});

test('a tea that is out of stock has no button', async ({ page }) => {
  await expect(card(page, 'Dragon Well').getByText('Out of stock')).toBeVisible();
  await expect(card(page, 'Dragon Well').getByRole('button')).toHaveCount(0);
  await expect(card(page, 'Sencha').getByRole('button')).toHaveCount(1);
});

test('a visitor changes an amount, and takes items out', async ({ page }) => {
  await add(page, 'Sencha');
  await add(page, 'Cast-iron teapot');
  await page.goto('/basket');

  const sencha = line(page, 'Sencha');
  await sencha.getByRole('spinbutton', { name: 'Amount of Sencha' }).fill('3');
  await sencha.getByRole('button', { name: 'Update: Sencha', exact: true }).click();
  await expect(line(page, 'Sencha').locator('.line-total')).toHaveText(formatPrice(3 * 18900));
  await expect(page.locator('.total strong')).toHaveText(formatPrice(3 * 18900 + 119000));

  await line(page, 'Sencha').getByRole('button', { name: 'Remove: Sencha', exact: true }).click();
  await expect(page.getByRole('heading', { level: 2 })).toHaveText(['Cast-iron teapot']);
  await expect(page.locator('.total strong')).toHaveText(formatPrice(119000));

  await line(page, 'Cast-iron teapot').getByRole('button', { name: 'Remove: Cast-iron teapot', exact: true }).click();
  await expect(page.getByText('Your basket is empty.')).toBeVisible();
  await page.getByRole('link', { name: 'Back to the store' }).click();
  await expect(page.getByRole('link', { name: /^Basket/ })).toHaveText('Basket');
});

test('a visitor cannot put in more than we have', async ({ page }) => {
  for (let i = 0; i < 3; i++) await add(page, 'Cast-iron teapot');
  const teapot = card(page, 'Cast-iron teapot');
  await expect(teapot.getByText('3 in your basket')).toBeVisible();
  await expect(teapot.getByText('That is all we have.')).toBeVisible();
  await expect(teapot.getByRole('button')).toHaveCount(0);
});

test('the basket stays in the browser for 2 hours', async ({ page, context }) => {
  await add(page, 'Peppermint');
  const later = await context.newPage();
  await later.goto('/basket');
  await expect(line(later, 'Peppermint')).toBeVisible();

  const [cookie] = await context.cookies();
  expect(cookie?.name).toBe('basket');
  expect(cookie?.httpOnly).toBe(true);
  const hours = ((cookie?.expires ?? 0) - Date.now() / 1000) / 3600;
  expect(hours).toBeGreaterThan(1.9);
  expect(hours).toBeLessThanOrEqual(2);
});
