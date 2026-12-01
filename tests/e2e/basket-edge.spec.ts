// Edge cases across the stories (FR-029, research B9, B10, quickstart C and D).
import { expect, test } from '@playwright/test';
import {
  addToBasket,
  basketCount,
  basketLine,
  openBasket,
  productCard,
  STORAGE_KEY,
  sampleIds,
  storeBasket,
  storedValue,
} from './basket-helpers.ts';

/** Words that must never show to a visitor. */
const TECHNICAL = /error|exception|undefined|null|NaN|SecurityError|localStorage/i;

test.describe('storage blocked: memory mode (FR-029)', () => {
  test.beforeEach(async ({ page }) => {
    await page.addInitScript(() => {
      const blocked = () => {
        throw new DOMException('The operation is insecure.', 'SecurityError');
      };
      Storage.prototype.setItem = blocked;
      Storage.prototype.getItem = blocked;
    });
  });

  test('story 1 and story 2 work while the page is open', async ({ page }) => {
    await page.goto('/');
    await addToBasket(page, 'Sencha');
    await addToBasket(page, 'Sencha');
    await addToBasket(page, 'Cast-iron teapot');
    await expect(basketCount(page)).toHaveText('3 items');
    const sencha = await productCard(page, 'Sencha').getAttribute('id');
    const teapot = await productCard(page, 'Cast-iron teapot').getAttribute('id');
    const hash = `#b=${sencha?.slice('product-'.length)}.2,${teapot?.slice('product-'.length)}.1`;
    await expect(page.locator('a.basket-link')).toHaveAttribute('href', `/basket${hash}`);

    await page.locator('a.basket-link').click();
    await expect(page.locator('li.basket-line h3')).toHaveText(['Sencha', 'Cast-iron teapot']);
    await expect(basketLine(page, 'Sencha').locator('.amount-input')).toHaveValue('2');
    await expect(basketCount(page)).toHaveText('3 items');
    await expect(page.locator('a.back-to-store')).toHaveAttribute('href', `/${hash}`);
    expect(await page.locator('body').textContent()).not.toMatch(TECHNICAL);

    // Back to the store: the basket comes along in the link.
    await page.locator('a.back-to-store').click();
    await expect(basketCount(page)).toHaveText('3 items');
  });

  test('a gone product in memory mode gets the general note', async ({ page }) => {
    await page.goto('/basket#b=9999.1');
    await expect(page.locator('.dropped')).toHaveText(
      'A product is no longer in the store, so we took it out of your basket.',
    );
    await expect(page.locator('.empty')).toHaveText('Your basket is empty');
    await expect(basketCount(page)).toHaveText('0 items');
  });
});

test.describe('JavaScript turned off (research B10)', () => {
  test.use({ javaScriptEnabled: false });

  test('no visible button, and the basket page says why', async ({ page }) => {
    await page.goto('/');
    await expect(page.locator('.add-to-basket').first()).toBeHidden();
    await expect(page.getByRole('button', { name: 'Add to basket' })).toHaveCount(0);
    await expect(page.locator('.basket-count')).toHaveText('0 items');
    await page.locator('a.basket-link').click();
    await expect(page).toHaveURL(/\/basket$/);
    // Playwright stops scripts, but its HTML parser still runs as if scripts
    // were on, so it never draws <noscript>. A browser with JavaScript off does.
    // So this checks the <noscript> content, not what is drawn.
    expect(await page.locator('noscript').evaluate((el) => el.textContent)).toContain(
      'Turn on JavaScript in your browser to use the basket.',
    );
    await expect(page.locator('#basket-area')).toBeEmpty();
    await expect(page.getByRole('link', { name: 'Back to the store' })).toBeVisible();
  });
});

test.describe('with the sample ids', () => {
  let ids: Record<string, number>;
  test.beforeEach(async ({ page }) => {
    ids = await sampleIds(page);
  });

  test('/basket/view answers 503: the closed text, and the basket does not change', async ({
    page,
  }) => {
    const lines = [{ id: ids.Sencha ?? 0, amount: 2, name: 'Sencha' }];
    await storeBasket(page, lines);
    await page.route('**/basket/view', (route) =>
      route.fulfill({
        status: 503,
        contentType: 'application/json',
        body: '{"error":"closed"}',
      }),
    );
    await page.goto('/basket');
    await expect(page.locator('#basket-area')).toHaveText(
      'The store is closed for a moment. Please try again later.',
    );
    await expect(page.locator('#basket-area p.closed')).toHaveCount(1);
    expect(await storedValue(page)).toEqual({ v: 1, lines });
    await expect(basketCount(page)).toHaveText('2 items');
  });

  test('a failed add shows the closed text, and the basket does not change', async ({ page }) => {
    await page.route('**/basket/add', (route) => route.abort());
    await page.goto('/');
    await productCard(page, 'Sencha').locator('.add-to-basket').click();
    await expect(productCard(page, 'Sencha').locator('.basket-note')).toHaveText(
      'The store is closed for a moment. Please try again later.',
    );
    await expect(basketCount(page)).toHaveText('0 items');
    expect(await storedValue(page)).toBeNull();
  });

  test('"not json" in storage gives an empty basket, with no error', async ({ page }) => {
    await page.evaluate((key) => localStorage.setItem(key, 'not json'), STORAGE_KEY);
    await page.goto('/');
    await expect(basketCount(page)).toHaveText('0 items');
    await openBasket(page);
    await expect(page.locator('#basket-area')).toHaveText('Your basket is empty');
  });

  test('an amount of 500 is lowered to the stock, with the line note', async ({ page }) => {
    await storeBasket(page, [{ id: ids.Sencha ?? 0, amount: 500, name: 'Sencha' }]);
    await openBasket(page);
    const line = basketLine(page, 'Sencha');
    await expect(line.locator('.amount-input')).toHaveValue('12');
    await expect(line.locator('.line-note')).toHaveText('We do not have more of this in stock');
    await expect(basketCount(page)).toHaveText('12 items');
  });

  test('an id of 9999 is dropped and named', async ({ page }) => {
    await storeBasket(page, [
      { id: 9999, amount: 1, name: 'Sencha' },
      { id: ids['Cast-iron teapot'] ?? 0, amount: 1, name: 'Cast-iron teapot' },
    ]);
    await openBasket(page);
    await expect(page.locator('.dropped')).toHaveText(
      'Sencha is no longer in the store, so we took it out of your basket.',
    );
    await expect(page.locator('li.basket-line h3')).toHaveText(['Cast-iron teapot']);
    const value = (await storedValue(page)) as { lines: { id: number }[] };
    expect(value.lines.map((l) => l.id)).toEqual([ids['Cast-iron teapot']]);
  });
});
