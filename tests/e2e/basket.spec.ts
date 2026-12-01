import type { Page } from '@playwright/test';
import { expect, test } from './fixtures.ts';

// The basket, as a visitor uses it. Each test has its own browser, so its own
// basket. The store runs with the seed products. Only checkout.spec.ts changes
// the stock, and only of Milk Oolong and porcelain cups.

const card = (page: Page, name: string) =>
  page.locator('[data-product]').filter({ has: page.getByRole('heading', { name, exact: true }) });
const line = (page: Page, name: string) =>
  page.locator('[data-line]').filter({ has: page.getByRole('heading', { name, exact: true }) });
const basketLink = (page: Page) => page.getByRole('link', { name: /^Basket/ });

/** Clicks the add button, and waits for the new page, with one more in the basket. */
async function add(page: Page, name: string) {
  const count = page.locator('.basket-count');
  const before = (await count.count()) === 0 ? 0 : Number(await count.textContent());
  await card(page, name).getByRole('button', { name: `Add ${name} to basket` }).click();
  await expect(count).toHaveText(String(before + 1));
  await expect(page).toHaveURL(/\/#product-/);
}

test('a visitor puts two teas and a teapot in the basket, and sees them there', async ({ page }) => {
  await page.goto('/');
  await expect(basketLink(page)).toHaveText('Basket');

  await add(page, 'Sencha');
  await expect(card(page, 'Sencha')).toContainText('In your basket: 1');
  await expect(basketLink(page)).toHaveAccessibleName('Basket 1 item');

  await add(page, 'Sencha');
  await add(page, 'Assam');
  await add(page, 'Cast-iron teapot');
  await expect(card(page, 'Sencha')).toContainText('In your basket: 2');
  await expect(basketLink(page)).toHaveAccessibleName('Basket 4 items');

  await basketLink(page).click();
  await expect(page).toHaveTitle('Your basket · Kettlebird');
  await expect(page.getByRole('heading', { level: 2 })).toHaveText(['Sencha', 'Assam', 'Cast-iron teapot']);
  await expect(page.getByRole('spinbutton', { name: 'Amount of Sencha' })).toHaveValue('2');
  await expect(line(page, 'Sencha').locator('.basket-sum')).toHaveText(/^378\sKč$/);
  // 2 × 189 + 169 + 1 490 = 2 037 Kč
  await expect(page.locator('[data-total]')).toHaveText(/^2\s037\sKč$/);
});

test('a tea that is not in stock has no add button', async ({ page }) => {
  await page.goto('/');
  for (const name of ['Gunpowder', 'Keemun', 'Peppermint']) {
    await expect(card(page, name).locator('.stock')).toHaveText('Out of stock');
    await expect(card(page, name).getByRole('button')).toHaveCount(0);
  }
});

test('a visitor changes the amount, and takes a tea out', async ({ page }) => {
  await page.goto('/');
  await add(page, 'Sencha');
  await add(page, 'Rooibos');
  await page.goto('/basket');

  const amount = page.getByRole('spinbutton', { name: 'Amount of Sencha' });
  await amount.fill('3');
  await line(page, 'Sencha').getByRole('button', { name: 'Update Sencha' }).click();
  await expect(amount).toHaveValue('3');
  // 3 × 189 + 139 = 706 Kč
  await expect(page.locator('[data-total]')).toHaveText(/^706\sKč$/);

  // Enter in the amount field updates the amount, and does not remove anything.
  await amount.fill('1');
  await amount.press('Enter');
  await expect(amount).toHaveValue('1');
  await expect(page.locator('[data-total]')).toHaveText(/^328\sKč$/);

  await page.getByRole('button', { name: 'Remove Rooibos' }).click();
  await expect(page.locator('[data-line]')).toHaveCount(1);
  await expect(page.locator('[data-total]')).toHaveText(/^189\sKč$/);

  await amount.fill('0');
  await amount.press('Enter');
  await expect(page.getByRole('heading', { name: 'Your basket is empty' })).toBeVisible();
  await expect(basketLink(page)).toHaveText('Basket');
});

test('the add button goes away when the basket holds all we have', async ({ page }) => {
  // Da Hong Pao: 5 in stock.
  await page.goto('/');
  for (let i = 0; i < 5; i++) await add(page, 'Da Hong Pao');
  await expect(card(page, 'Da Hong Pao')).toContainText('In your basket: 5');
  await expect(card(page, 'Da Hong Pao')).toContainText('That is all we have.');
  await expect(card(page, 'Da Hong Pao').getByRole('button')).toHaveCount(0);
});

test('the basket stays in the browser: after a reload, and in a new tab', async ({ page, context }) => {
  await page.goto('/');
  await add(page, 'Chamomile');
  await page.reload();
  await expect(basketLink(page)).toHaveAccessibleName('Basket 1 item');

  const tab = await context.newPage();
  await tab.goto('/basket');
  await expect(tab.getByRole('heading', { level: 2 })).toHaveText(['Chamomile']);
  await tab.close();
});

test('the basket cookie holds no price, only ids and amounts', async ({ page, context }) => {
  await page.goto('/');
  await add(page, 'Sencha');
  const [cookie] = (await context.cookies()).filter((c) => c.name === 'basket');
  expect(cookie?.value).toMatch(/^\d+:1$/);
  expect(cookie?.httpOnly).toBe(true);
  expect(cookie?.sameSite).toBe('Lax');
});

test('an empty basket says so, and links back to the teas', async ({ page }) => {
  await page.goto('/basket');
  await expect(page.getByRole('heading', { name: 'Your basket is empty' })).toBeVisible();
  await page.getByRole('link', { name: 'See all our teas' }).click();
  await expect(page.getByRole('heading', { level: 2 }).first()).toHaveText('Green tea');
});

test('the basket page fits the screen, with no sideways scroll', async ({ page }) => {
  await page.goto('/');
  await add(page, 'Darjeeling First Flush');
  await add(page, 'Glass teapot');
  await page.goto('/basket');
  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
  );
  expect(overflow).toBeLessThanOrEqual(0);
});
