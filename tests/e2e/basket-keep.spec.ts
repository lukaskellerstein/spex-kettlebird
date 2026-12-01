// Story 4: the basket stays in the same browser (FR-022, SC-005, research B12).
// A new page in the same context is "the same browser". A new context is
// "another browser". A saved storageState is "close the browser and open it".
import { expect, test } from '@playwright/test';
import { addToBasket, basketCount, basketLine, openBasket } from './basket-helpers.ts';

test('scenario 1: close the page, open a new one: 2 × Sencha (SC-005)', async ({ context }) => {
  const first = await context.newPage();
  await first.goto('/');
  await addToBasket(first, 'Sencha');
  await addToBasket(first, 'Sencha');
  await first.close();

  const second = await context.newPage();
  await second.goto('/');
  await expect(basketCount(second)).toHaveText('2 items');
  await openBasket(second);
  await expect(basketLine(second, 'Sencha').locator('.amount-input')).toHaveValue('2');
});

test('scenario 1: close the browser and open it again (saved storageState)', async ({
  browser,
  page,
}) => {
  await page.goto('/');
  await addToBasket(page, 'Sencha');
  await addToBasket(page, 'Sencha');
  const origin = new URL(page.url()).origin;
  const state = await page.context().storageState();
  await page.context().close();

  const again = await browser.newContext({ storageState: state, baseURL: origin });
  try {
    const page2 = await again.newPage();
    await page2.goto('/');
    await expect(basketCount(page2)).toHaveText('2 items');
    await openBasket(page2);
    await expect(basketLine(page2, 'Sencha').locator('.amount-input')).toHaveValue('2');
  } finally {
    await again.close();
  }
});

test('scenario 2: a second tab adds a teapot, the first tab link updates', async ({ context }) => {
  const tab1 = await context.newPage();
  await tab1.goto('/');
  await addToBasket(tab1, 'Sencha');
  await expect(basketCount(tab1)).toHaveText('1 item');

  const tab2 = await context.newPage();
  await tab2.goto('/');
  await addToBasket(tab2, 'Cast-iron teapot');
  await expect(basketCount(tab2)).toHaveText('2 items');

  // The storage event updates tab 1 with no reload.
  await expect(basketCount(tab1)).toHaveText('2 items');
});

test('scenario 2: the basket page of tab 1 shows the teapot from tab 2', async ({ context }) => {
  const tab1 = await context.newPage();
  await tab1.goto('/');
  await addToBasket(tab1, 'Sencha');
  await openBasket(tab1);
  await expect(tab1.locator('li.basket-line')).toHaveCount(1);

  const tab2 = await context.newPage();
  await tab2.goto('/');
  await addToBasket(tab2, 'Cast-iron teapot');

  await expect(tab1.locator('li.basket-line h3')).toHaveText(['Sencha', 'Cast-iron teapot']);
  await expect(basketCount(tab1)).toHaveText('2 items');
});

test('scenario 3: another browser shows an empty basket', async ({ browser, page }) => {
  await page.goto('/');
  await addToBasket(page, 'Sencha');
  const origin = new URL(page.url()).origin;

  const other = await browser.newContext({ baseURL: origin });
  try {
    const page2 = await other.newPage();
    await page2.goto('/');
    await expect(basketCount(page2)).toHaveText('0 items');
  } finally {
    await other.close();
  }
});
