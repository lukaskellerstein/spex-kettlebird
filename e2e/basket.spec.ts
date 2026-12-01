import { expect, test, type Page } from '@playwright/test';

// Each test gets a fresh browser context, so baskets are never shared between tests.

const url = (): string => {
  const value = process.env.KETTLEBIRD_URL;
  if (!value) throw new Error('KETTLEBIRD_URL is not set; run through `npm run test:e2e`.');
  return value;
};

const card = (page: Page, name: string) =>
  page.locator('li.product', { has: page.getByRole('heading', { name, exact: true }) });

const basketLine = (page: Page, name: string) =>
  page.locator('tr.line', { has: page.locator('td.name', { hasText: name }) });

async function addToBasket(page: Page, name: string): Promise<void> {
  const loaded = page.waitForEvent('load');
  await card(page, name).getByRole('button', { name: 'Add to basket' }).click();
  await loaded;
}

test('add teas and a cup, change an amount, remove a line, check the total', async ({ page }) => {
  await page.goto(url());
  await expect(page.getByRole('link', { name: 'Basket (0)' })).toBeVisible();

  await addToBasket(page, 'Dragon Well');
  await expect(page).toHaveURL(/\/#product-\d+$/);
  await expect(card(page, 'Dragon Well').locator('.in-basket')).toHaveText('In basket: 1');
  await addToBasket(page, 'Dragon Well');
  await expect(page.getByRole('link', { name: 'Basket (2)' })).toBeVisible();
  await expect(card(page, 'Dragon Well').locator('.in-basket')).toHaveText('In basket: 2');

  await addToBasket(page, 'Sencha Yamato');
  await addToBasket(page, 'Porcelain Cups (set of 2)');
  await expect(page.getByRole('link', { name: 'Basket (4)' })).toBeVisible();

  await page.getByRole('link', { name: 'Basket (4)' }).click();
  await expect(page).toHaveURL(/\/basket$/);
  await expect(page.locator('tr.line')).toHaveCount(3);
  const dragonWell = basketLine(page, 'Dragon Well');
  await expect(dragonWell.getByRole('spinbutton')).toHaveValue('2');
  await expect(dragonWell.locator('.line-total')).toHaveText(/^900\s+Kč$/);
  // 2 × 450 + 320 + 349,50
  await expect(page.locator('.total-price')).toHaveText(/^1\s569,50\s+Kč$/);
  await expect(page.getByText('Shipping is added at checkout.')).toBeVisible();

  // Change the cups to 3.
  const cups = basketLine(page, 'Porcelain Cups');
  await cups.getByRole('spinbutton').fill('3');
  await cups.getByRole('button', { name: 'Update' }).click();
  await expect(basketLine(page, 'Porcelain Cups').locator('.line-total')).toHaveText(/^1\s048,50\s+Kč$/);
  // 900 + 320 + 1 048,50
  await expect(page.locator('.total-price')).toHaveText(/^2\s268,50\s+Kč$/);

  // Remove the Sencha.
  await basketLine(page, 'Sencha Yamato').getByRole('button', { name: 'Remove' }).click();
  await expect(page.locator('tr.line')).toHaveCount(2);
  await expect(basketLine(page, 'Sencha Yamato')).toHaveCount(0);
  // 900 + 1 048,50
  await expect(page.locator('.total-price')).toHaveText(/^1\s948,50\s+Kč$/);
  await expect(page.getByRole('link', { name: 'Basket (5)' })).toBeVisible();
});

test('the amount is capped at the stock', async ({ page }) => {
  await page.goto(url());
  await addToBasket(page, 'Dragon Well');
  await page.goto(`${url()}/basket`);
  const line = basketLine(page, 'Dragon Well');
  // Bypass the browser's own max check to send an amount above the stock.
  await line.getByRole('spinbutton').evaluate((el: HTMLInputElement) => el.removeAttribute('max'));
  await line.getByRole('spinbutton').fill('20');
  await line.getByRole('button', { name: 'Update' }).click();
  await expect(basketLine(page, 'Dragon Well').getByRole('spinbutton')).toHaveValue('7');
  await expect(basketLine(page, 'Dragon Well')).toContainText('Only 7 in stock');

  // "Add" at the cap changes nothing.
  await page.goto(url());
  await addToBasket(page, 'Dragon Well');
  await expect(card(page, 'Dragon Well').locator('.in-basket')).toHaveText('In basket: 7');
  await expect(page.getByRole('link', { name: 'Basket (7)' })).toBeVisible();
});

test('an out-of-stock product has no add button', async ({ page }) => {
  await page.goto(url());
  const soldOut = card(page, 'Oriental Beauty');
  await expect(soldOut.locator('.stock')).toHaveText('Out of stock');
  await expect(soldOut.getByRole('button', { name: 'Add to basket' })).toHaveCount(0);
  await expect(card(page, 'Dragon Well').getByRole('button', { name: 'Add to basket' })).toHaveCount(1);
});

test('the basket survives a reload and a new tab in the same browser', async ({ page, context }) => {
  await page.goto(url());
  await addToBasket(page, 'Dragon Well');
  await addToBasket(page, 'Dragon Well');

  await page.reload();
  await expect(page.getByRole('link', { name: 'Basket (2)' })).toBeVisible();

  await page.close();
  const again = await context.newPage();
  await again.goto(`${url()}/basket`);
  const line = basketLine(again, 'Dragon Well');
  await expect(line.getByRole('spinbutton')).toHaveValue('2');
  await expect(line.locator('.line-total')).toHaveText(/^900\s+Kč$/);
});

test('an empty basket says so and links back to the store', async ({ page }) => {
  await page.goto(`${url()}/basket`);
  await expect(page.getByText('Your basket is empty.')).toBeVisible();
  await page.getByRole('link', { name: 'Back to the store' }).click();
  await expect(page.locator('section.group').first()).toBeVisible();
});
