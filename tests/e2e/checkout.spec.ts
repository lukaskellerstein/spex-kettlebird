import type { Page } from '@playwright/test';
import { expect, test } from './fixtures.ts';

// The checkout, as a visitor uses it. All tests share one store, so the orders
// here take only Milk Oolong (20 in stock) and porcelain cups (24): the other
// browser tests count on the stock of the rest.

const card = (page: Page, name: string) =>
  page.locator('[data-product]').filter({ has: page.getByRole('heading', { name, exact: true }) });
const basketLink = (page: Page) => page.getByRole('link', { name: /^Basket/ });

async function add(page: Page, name: string) {
  const count = page.locator('.basket-count');
  const before = (await count.count()) === 0 ? 0 : Number(await count.textContent());
  await card(page, name).getByRole('button', { name: `Add ${name} to basket` }).click();
  await expect(count).toHaveText(String(before + 1));
}

async function fillAddress(page: Page, fields: Partial<Record<string, string>> = {}) {
  const values = {
    Name: 'Jana Nováková',
    Email: 'jana.novakova@example.cz',
    'Street and house number': 'Lipová 12',
    'Town or city': 'Praha 2',
    'Postal code': '12000',
    ...fields,
  };
  for (const [label, value] of Object.entries(values)) {
    await page.getByLabel(label, { exact: true }).fill(value ?? '');
  }
}

test('a visitor orders with no account, and sees the order', async ({ page }) => {
  await page.goto('/');
  await add(page, 'Milk Oolong');
  await add(page, 'Porcelain cup');
  await basketLink(page).click();

  await expect(page.getByText('Shipping inside Czechia: 99 Kč for the whole order.')).toBeVisible();
  await page.getByRole('link', { name: 'Go to checkout' }).click();

  await expect(page).toHaveTitle('Checkout · Kettlebird');
  const summary = page.getByRole('region', { name: 'Your order' });
  await expect(summary.getByRole('listitem')).toHaveText([/1 × Milk Oolong\s*279\sKč/, /1 × Porcelain cup\s*290\sKč/]);
  // 279 + 290 = 569 Kč, and 99 Kč shipping.
  await expect(summary.locator('[data-items]')).toHaveText(/^569\sKč$/);
  await expect(summary.locator('[data-shipping]')).toHaveText(/^99\sKč$/);
  await expect(summary.locator('[data-total]')).toHaveText(/^668\sKč$/);
  await expect(page.locator('[data-checkout-total]')).toHaveText(/^668\sKč$/);
  await expect(page.getByText('We ship only inside Czechia.')).toBeVisible();

  await fillAddress(page);
  await page.getByRole('button', { name: 'Place order' }).click();

  await expect(page.getByRole('heading', { name: 'Thank you for your order' })).toBeVisible();
  await expect(page).toHaveURL(/\/orders\/[\w-]{22}$/);
  await expect(page.locator('[data-order-number]')).toHaveText(/^\d+$/);
  await expect(page.locator('[data-total]')).toHaveText(/^668\sKč$/);
  await expect(page.locator('address')).toHaveText(/Jana Nováková\s+Lipová 12\s+120 00 Praha 2\s+Czechia/);
  await expect(basketLink(page)).toHaveText('Basket');

  // The order page stays, and the basket is empty now.
  const orderUrl = page.url();
  await page.goto('/basket');
  await expect(page.getByRole('heading', { name: 'Your basket is empty' })).toBeVisible();
  await page.goto(orderUrl);
  await expect(page.getByRole('heading', { name: 'Thank you for your order' })).toBeVisible();
});

test('a wrong field gets a message, and the visitor keeps what they wrote', async ({ page, consoleProblems }) => {
  await page.goto('/');
  await add(page, 'Milk Oolong');
  await page.goto('/checkout');

  // Bratislava is in Slovakia: outside the country.
  await fillAddress(page, { Email: 'jana@', 'Postal code': '811 01' });
  await page.getByRole('button', { name: 'Place order' }).click();

  await expect(page.getByText('Please check the fields marked below.')).toBeVisible();
  // The browser logs the 422 answer itself. That one is expected here.
  expect(consoleProblems.splice(0)).toEqual([expect.stringMatching(/status of 422/)]);

  const email = page.getByLabel('Email', { exact: true });
  await expect(email).toHaveValue('jana@');
  await expect(email).toHaveAttribute('aria-invalid', 'true');
  await expect(email).toHaveAccessibleDescription(/This is not an email address/);
  await expect(page.getByLabel('Postal code')).toHaveAccessibleDescription(/We ship only inside Czechia/);
  await expect(page.getByLabel('Street and house number')).toHaveValue('Lipová 12');
  await expect(page.getByLabel('Street and house number')).not.toHaveAttribute('aria-invalid');

  await email.fill('jana.novakova@example.cz');
  await page.getByLabel('Postal code').fill('602 00');
  await page.getByRole('button', { name: 'Place order' }).click();
  await expect(page.getByRole('heading', { name: 'Thank you for your order' })).toBeVisible();
  await expect(page.locator('address')).toContainText('602 00 Praha 2');
});

test('a line above the stock of now sends the visitor back to the basket', async ({ page, context }) => {
  // Da Hong Pao: 5 in stock. The cookie asks for 9, as if the stock fell
  // after the visitor put the tea in the basket.
  await page.goto('/');
  await add(page, 'Da Hong Pao');
  const [cookie] = (await context.cookies()).filter((c) => c.name === 'basket');
  await context.addCookies([{ ...cookie!, value: cookie!.value.replace(/:1$/, ':9') }]);

  await page.goto('/checkout');
  await expect(page).toHaveURL(/\/basket\?refused=stock$/);
  await expect(page.getByText('We cannot take the order yet.')).toBeVisible();
  await expect(page.getByText('We have only 5.')).toBeVisible();
  await expect(page.getByRole('link', { name: 'Go to checkout' })).toHaveCount(0);

  // Update takes the amount that we have, and the way to the checkout opens.
  await page.getByRole('button', { name: 'Update Da Hong Pao' }).click();
  await expect(page.getByText('We have only 5.')).toHaveCount(0);
  await page.getByRole('link', { name: 'Go to checkout' }).click();
  await expect(page).toHaveTitle('Checkout · Kettlebird');
});

test('the checkout page fits the screen, with no sideways scroll', async ({ page }) => {
  await page.goto('/');
  await add(page, 'Porcelain cup');
  await page.goto('/checkout');
  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
  );
  expect(overflow).toBeLessThanOrEqual(0);
});
