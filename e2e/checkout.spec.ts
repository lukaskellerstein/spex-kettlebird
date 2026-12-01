import type { Page } from '@playwright/test';
import { paths, shipping } from '../src/config.ts';
import { formatPrice } from '../src/money.ts';
import { SHORT_OF_STOCK } from '../src/page.ts';
import { loadSeed } from '../src/seed.ts';
import { expect, test } from './fixtures.ts';

// The server runs on the sample catalog, and all tests share it. An order takes
// stock, so these tests buy only teas that have plenty: the other tests still
// see them in stock. They never buy the cast-iron teapot (3 in stock).

const seed = loadSeed(paths.seed);
/** A new data file gets the sample items in order, so the ids are 1, 2, 3 … */
const idOf = (name: string): number => seed.findIndex((it) => it.name === name) + 1;
const priceOf = (name: string): number => seed.find((it) => it.name === name)?.priceCents ?? 0;

const card = (page: Page, name: string) =>
  page.getByRole('listitem').filter({ has: page.getByRole('heading', { name, exact: true, level: 3 }) });

async function add(page: Page, name: string): Promise<void> {
  await card(page, name).getByRole('button', { name: `Add to basket: ${name}`, exact: true }).click();
  await expect(card(page, name).getByText(/in your basket/)).toBeVisible();
}

async function fillAddress(page: Page, postalCode: string): Promise<void> {
  await page.getByLabel('Your name').fill('Jana Nováková');
  await page.getByLabel('Email').fill('jana@example.cz');
  await page.getByLabel('Street and house number').fill('Korunní 12');
  await page.getByLabel('Town or city').fill('Praha');
  await page.getByLabel('Postal code').fill(postalCode);
}

test('a visitor checks out with no account, and sees the order', async ({ page }) => {
  await page.goto('/');
  await add(page, 'Assam Breakfast');
  await add(page, 'Assam Breakfast');
  await add(page, 'Tie Guan Yin');
  await page.getByRole('link', { name: 'Basket (3)' }).click();
  await page.getByRole('link', { name: 'Check out' }).click();

  await expect(page).toHaveURL(/\/checkout$/);
  await expect(page.getByRole('heading', { name: 'Check out', level: 1 })).toBeVisible();
  const items = 2 * priceOf('Assam Breakfast') + priceOf('Tie Guan Yin');
  const summary = page.getByRole('region', { name: 'Your order' });
  await expect(summary.getByRole('listitem')).toHaveText([/2 × Assam Breakfast/, /1 × Tie Guan Yin/]);
  await expect(summary.locator('.sums dd')).toHaveText([
    formatPrice(items),
    formatPrice(shipping.flatCents),
    formatPrice(items + shipping.flatCents),
  ]);
  await expect(page.getByText('We ship only inside Czechia.')).toBeVisible();

  await fillAddress(page, '12000');
  await page.getByRole('button', { name: 'Place order' }).click();

  await expect(page).toHaveURL(/\/order\/[A-Za-z0-9_-]{22}$/);
  await expect(page.getByRole('heading', { name: 'Thank you for your order', level: 1 })).toBeVisible();
  await expect(page.getByText(/^Order number \d+$/)).toBeVisible();
  await expect(page.locator('.sums .grand dd')).toHaveText(formatPrice(items + shipping.flatCents));
  await expect(page.locator('address')).toHaveText(/Jana Nováková\s*Korunní 12\s*120 00 Praha\s*Czechia/);

  // The same link shows the order again; the basket is empty now.
  await page.reload();
  await expect(page.getByRole('heading', { name: 'Thank you for your order', level: 1 })).toBeVisible();
  await page.getByRole('link', { name: 'Back to the store' }).click();
  await expect(page.getByRole('link', { name: /^Basket/ })).toHaveText('Basket');
});

test('an address outside Czechia gets a message, and the visitor fixes it', async ({ page, consoleErrors }) => {
  await page.goto('/');
  await add(page, 'Assam Breakfast');
  await page.goto('/checkout');

  await fillAddress(page, '811 01');
  await page.getByRole('button', { name: 'Place order' }).click();

  await expect(page.getByText('Please check the marked fields.')).toBeVisible();
  // The form comes back with status 422, and the browser logs that itself. That one is expected.
  expect(consoleErrors).toEqual([expect.stringMatching(/422/)]);
  consoleErrors.length = 0;
  const postalCode = page.getByLabel('Postal code');
  await expect(postalCode).toHaveAttribute('aria-invalid', 'true');
  await expect(postalCode).toHaveAccessibleDescription(/We ship only inside Czechia/);
  await expect(page.getByLabel('Your name')).toHaveValue('Jana Nováková');

  await postalCode.fill('602 00');
  await page.getByRole('button', { name: 'Place order' }).click();
  await expect(page.getByRole('heading', { name: 'Thank you for your order', level: 1 })).toBeVisible();
  await expect(page.locator('address')).toContainText('602 00 Praha');
});

test('a basket with more than we have goes back to the basket, until the visitor fixes it', async ({
  page,
  context,
  baseURL,
}) => {
  // 5 cast-iron teapots, but we have only 3. A basket from before the stock went down looks like this.
  await context.addCookies([{ name: 'basket', value: `${idOf('Cast-iron teapot')}:5`, url: baseURL ?? '' }]);

  await page.goto('/checkout');
  await expect(page).toHaveURL(/\/basket$/);
  await expect(page.getByRole('alert')).toHaveText(SHORT_OF_STOCK);
  await expect(page.getByRole('link', { name: 'Check out' })).toHaveCount(0);

  // The amount box already shows what we have. "Update" takes it.
  await page.getByRole('button', { name: 'Update: Cast-iron teapot', exact: true }).click();
  await expect(page.getByRole('alert')).toHaveCount(0);
  await page.getByRole('link', { name: 'Check out' }).click();
  await expect(page.getByRole('region', { name: 'Your order' }).getByRole('listitem')).toHaveText([
    /3 × Cast-iron teapot/,
  ]);
});

test('a tea that went out of stock must come out of the basket first', async ({ page, context, baseURL }) => {
  const basket = `${idOf('Peppermint')}:1|${idOf('Dragon Well')}:1`;
  await context.addCookies([{ name: 'basket', value: basket, url: baseURL ?? '' }]);

  await page.goto('/basket');
  await expect(page.getByRole('alert')).toHaveText(SHORT_OF_STOCK);
  await page.getByRole('button', { name: 'Remove: Dragon Well', exact: true }).click();
  await expect(page.getByRole('alert')).toHaveCount(0);
  await expect(page.getByRole('link', { name: 'Check out' })).toBeVisible();
});
