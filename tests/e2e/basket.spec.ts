// Spec basket, in a real browser, on the test seed ("sencha" stock 5 at 189 Kč,
// "Gyokuro" stock 0, "Clay teapot" stock 2 at 1 290 Kč, "Assam" stock 8).
// These tests never change the stock or a price: the e2e tests share one data
// file. Each test has its own browser context, so its own cookies.

import { expect, test, type Locator, type Page } from '@playwright/test';

const NBSP = ' ';

/** A product card on the catalog, or a line on the basket page: both are articles named by the product. */
const article = (page: Page, name: string): Locator => page.getByRole('article', { name, exact: true });

async function addFromCatalog(page: Page, name: string, times = 1): Promise<void> {
  if (!page.url().endsWith('/') && !/#product-\d+$/.test(page.url())) await page.goto('/');
  for (let i = 1; i <= times; i++) {
    await article(page, name).getByRole('button', { name: 'Add to basket' }).click();
    await expect(article(page, name).locator('.in-basket')).toHaveText(`In your basket: ${i}`);
  }
}

async function setAmount(page: Page, name: string, amount: string): Promise<void> {
  const line = article(page, name);
  await line.getByLabel('Amount').fill(amount);
  await line.getByRole('button', { name: 'Update' }).click();
}

test('add "sencha" twice: back at its card, "In your basket: 2", header "Basket (2)"', async ({ page }) => {
  await page.goto('/');
  await expect(page.getByRole('link', { name: 'Basket (0)' })).toHaveAttribute('href', '/basket');
  await addFromCatalog(page, 'sencha', 2);
  await expect(page).toHaveURL(/\/#product-\d+$/);
  const id = /#(product-\d+)$/.exec(page.url())![1]!;
  await expect(article(page, 'sencha').locator('h3')).toHaveAttribute('id', id);
  await expect(page.getByRole('link', { name: 'Basket (2)' })).toBeVisible();
  await expect(article(page, 'sencha').getByRole('button', { name: 'Add to basket' })).toBeVisible();
});

test('add "Clay teapot" twice: "That is all we have." and no button', async ({ page }) => {
  await addFromCatalog(page, 'Clay teapot', 2);
  const teapot = article(page, 'Clay teapot');
  await expect(teapot.locator('.all-in')).toHaveText('That is all we have.');
  await expect(teapot.getByRole('button')).toHaveCount(0);
});

test('"Gyokuro" is out of stock and has no "Add to basket" button', async ({ page }) => {
  await page.goto('/');
  const gyokuro = article(page, 'Gyokuro');
  await expect(gyokuro.locator('.stock')).toHaveText('Out of stock');
  await expect(gyokuro.getByRole('button')).toHaveCount(0);
});

test('the basket page lists 2 "sencha" and 1 "Clay teapot" in that order, with the total', async ({ page }) => {
  await addFromCatalog(page, 'sencha', 2);
  await addFromCatalog(page, 'Clay teapot', 1);
  await page.getByRole('link', { name: 'Basket (3)' }).click();
  await expect(page).toHaveURL(/\/basket$/);
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Your basket');
  await expect(page.getByRole('heading', { level: 2 })).toHaveText(['sencha', 'Clay teapot']);

  const sencha = article(page, 'sencha');
  await expect(sencha.locator('.line-each .price')).toHaveText(`189${NBSP}Kč`);
  await expect(sencha.getByLabel('Amount')).toHaveValue('2');
  await expect(sencha.locator('.line-price')).toHaveText(`378${NBSP}Kč`);
  const teapot = article(page, 'Clay teapot');
  await expect(teapot.locator('.line-each .price')).toHaveText(`1${NBSP}290${NBSP}Kč`);
  await expect(teapot.getByLabel('Amount')).toHaveValue('1');
  await expect(teapot.locator('.line-price')).toHaveText(`1${NBSP}290${NBSP}Kč`);

  await expect(page.locator('.total-price')).toHaveText(`1${NBSP}668${NBSP}Kč`);
  await expect(page.getByText('Shipping is not included.')).toBeVisible();
});

test('update "sencha" from 1 to 3 gives the line price 567 Kč', async ({ page }) => {
  await addFromCatalog(page, 'sencha');
  await page.goto('/basket');
  await setAmount(page, 'sencha', '3');
  await expect(page).toHaveURL(/\/basket$/);
  await expect(article(page, 'sencha').locator('.line-price')).toHaveText(`567${NBSP}Kč`);
  await expect(page.getByRole('link', { name: 'Basket (3)' })).toBeVisible();
});

test('update "sencha" to 9 gives 5 and "We have only 5 of sencha."', async ({ page }) => {
  await addFromCatalog(page, 'sencha');
  await page.goto('/basket');
  await setAmount(page, 'sencha', '9');
  await expect(page.getByRole('status')).toHaveText('We have only 5 of sencha.');
  await expect(article(page, 'sencha').getByLabel('Amount')).toHaveValue('5');
  // The message shows once.
  await page.reload();
  await expect(page.getByRole('status')).toHaveCount(0);
  await expect(article(page, 'sencha').getByLabel('Amount')).toHaveValue('5');
});

test('update to 0 takes the product out', async ({ page }) => {
  await addFromCatalog(page, 'sencha');
  await addFromCatalog(page, 'Assam');
  await page.goto('/basket');
  await setAmount(page, 'sencha', '0');
  await expect(page.getByRole('heading', { level: 2 })).toHaveText(['Assam']);
});

test('remove one of two products, then the last one', async ({ page }) => {
  await addFromCatalog(page, 'sencha', 2);
  await addFromCatalog(page, 'Assam');
  await page.goto('/basket');
  await article(page, 'sencha').getByRole('button', { name: 'Remove' }).click();
  await expect(page.getByRole('heading', { level: 2 })).toHaveText(['Assam']);
  await expect(article(page, 'Assam').getByLabel('Amount')).toHaveValue('1');

  await article(page, 'Assam').getByRole('button', { name: 'Remove' }).click();
  await expect(page.getByText('Your basket is empty.')).toBeVisible();
  await expect(page.getByRole('link', { name: 'Back to the tea' })).toHaveAttribute('href', '/');
  await expect(page.locator('.total')).toHaveCount(0);
  expect(await page.context().cookies()).toEqual([]);
});

test('a new visitor who opens / and /basket gets no cookie', async ({ page }) => {
  await page.goto('/');
  await page.goto('/basket');
  await expect(page.getByText('Your basket is empty.')).toBeVisible();
  expect(await page.context().cookies()).toEqual([]);
});

test('after an add, the basket cookie is HttpOnly, SameSite=Lax, and lasts 2 hours', async ({ page }) => {
  await addFromCatalog(page, 'sencha');
  const cookies = await page.context().cookies();
  expect(cookies.map((c) => c.name)).toEqual(['basket']);
  const basket = cookies[0]!;
  expect(basket.httpOnly).toBe(true);
  expect(basket.sameSite).toBe('Lax');
  expect(basket.path).toBe('/');
  // A persistent cookie, so it stays when the browser closes, for 2 hours.
  expect(Math.abs(basket.expires - (Date.now() / 1000 + 7200))).toBeLessThan(60);
});

test('the basket stays in the same browser, and another browser has its own', async ({ page, browser, baseURL }) => {
  await addFromCatalog(page, 'sencha');

  const samePage = await page.context().newPage();
  await samePage.goto('/basket');
  await expect(article(samePage, 'sencha').getByLabel('Amount')).toHaveValue('1');

  const other = await browser.newContext({ baseURL });
  const otherPage = await other.newPage();
  await otherPage.goto('/basket');
  await expect(otherPage.getByText('Your basket is empty.')).toBeVisible();
  await other.close();
});

test('every request of the basket flow goes to the store itself', async ({ page, baseURL }) => {
  const origins = new Set<string>();
  page.on('request', (req) => {
    const url = new URL(req.url());
    if (url.protocol !== 'data:') origins.add(url.origin);
  });
  await addFromCatalog(page, 'sencha');
  await page.goto('/basket');
  await setAmount(page, 'sencha', '2');
  await expect(article(page, 'sencha').locator('.line-price')).toHaveText(`378${NBSP}Kč`);
  expect([...origins]).toEqual([new URL(baseURL!).origin]);
});

test.describe('on a phone, 360 px wide', () => {
  test.use({ viewport: { width: 360, height: 780 } });

  async function expectInside(locator: Locator, what: string): Promise<void> {
    await locator.scrollIntoViewIfNeeded();
    const box = await locator.boundingBox();
    expect(box, what).not.toBeNull();
    expect(box!.width, what).toBeGreaterThan(0);
    expect(box!.x, what).toBeGreaterThanOrEqual(0);
    expect(box!.x + box!.width, what).toBeLessThanOrEqual(360);
  }

  test('each "Add to basket" button on the catalog is inside the window', async ({ page }) => {
    await page.goto('/');
    const buttons = page.getByRole('button', { name: 'Add to basket' });
    const count = await buttons.count();
    expect(count).toBe(5);
    for (let i = 0; i < count; i++) await expectInside(buttons.nth(i), `button ${i}`);
    await expectInside(page.getByRole('link', { name: 'Basket (0)' }), 'basket link');
  });

  test('the basket page with 2 lines is not wider than the window, and shows every part', async ({ page }) => {
    await addFromCatalog(page, 'sencha', 2);
    await addFromCatalog(page, 'Clay teapot');
    await page.goto('/basket');
    const widths = await page.evaluate(() => ({
      scroll: document.documentElement.scrollWidth,
      window: window.innerWidth,
    }));
    expect(widths.scroll).toBeLessThanOrEqual(widths.window);

    for (const name of ['sencha', 'Clay teapot']) {
      const line = article(page, name);
      await expectInside(line.locator('.line-name'), `${name} name`);
      await expectInside(line.locator('.line-each'), `${name} price for one`);
      await expectInside(line.getByLabel('Amount'), `${name} amount`);
      await expectInside(line.getByRole('button', { name: 'Update' }), `${name} Update`);
      await expectInside(line.getByRole('button', { name: 'Remove' }), `${name} Remove`);
      await expectInside(line.locator('.line-price'), `${name} line price`);
    }
    await expectInside(page.locator('.total'), 'total');
  });
});
