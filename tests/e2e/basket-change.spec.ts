// Story 3: change the amount, or take a product out (FR-017 to FR-021, SC-006).
import { expect, type Page, test } from '@playwright/test';
import {
  basketCount,
  basketLine,
  kc,
  openBasket,
  sampleIds,
  storeBasket,
  storedValue,
} from './basket-helpers.ts';

let ids: Record<string, number>;

test.beforeEach(async ({ page }) => {
  ids = await sampleIds(page);
});

async function startWith(page: Page, lines: [string, number][]): Promise<void> {
  await storeBasket(
    page,
    lines.map(([name, amount]) => ({ id: ids[name] ?? 0, amount, name })),
  );
  await openBasket(page);
}

/** Types into the amount field and presses Enter. */
async function typeAmount(page: Page, name: string, text: string): Promise<void> {
  const input = basketLine(page, name).locator('.amount-input');
  await input.fill('');
  await input.pressSequentially(text);
  await input.press('Enter');
}

/** Counts the /basket/view requests from now on. */
function countViewRequests(page: Page): { count: number } {
  const counter = { count: 0 };
  page.on('request', (req) => {
    if (req.url().endsWith('/basket/view')) counter.count += 1;
  });
  return counter;
}

test('+ gives amount 3 and 567 Kč, and the total and link change', async ({ page }) => {
  await startWith(page, [['Sencha', 2]]);
  const line = basketLine(page, 'Sencha');
  await line.locator('.amount-up').click();
  await expect(line.locator('.amount-input')).toHaveValue('3');
  await expect(line.locator('.line-price')).toHaveText(kc(567));
  await expect(page.locator('.total-price')).toHaveText(kc(567));
  await expect(basketCount(page)).toHaveText('3 items');
  // The focus comes back to the same control of the same line.
  await expect(basketLine(page, 'Sencha').locator('.amount-up')).toBeFocused();
});

test('scenario 1, 2: type 3, then 1', async ({ page }) => {
  await startWith(page, [['Sencha', 1]]);
  const line = basketLine(page, 'Sencha');
  await typeAmount(page, 'Sencha', '3');
  await expect(line.locator('.line-price')).toHaveText(kc(567));
  await expect(page.locator('.total-price')).toHaveText(kc(567));
  await expect(basketCount(page)).toHaveText('3 items');
  await typeAmount(page, 'Sencha', '1');
  await expect(line.locator('.line-price')).toHaveText(kc(189));
  await expect(basketCount(page)).toHaveText('1 item');
});

for (const text of ['1.5', '0', '-2', 'abc']) {
  test(`typed "${text}" puts the old value back and sends no request (FR-021)`, async ({
    page,
  }) => {
    await startWith(page, [['Sencha', 3]]);
    const views = countViewRequests(page);
    await typeAmount(page, 'Sencha', text);
    await expect(basketLine(page, 'Sencha').locator('.amount-input')).toHaveValue('3');
    await page.waitForTimeout(200);
    expect(views.count).toBe(0);
    await expect(basketCount(page)).toHaveText('3 items');
  });
}

test('typed 50 on Sencha gives 12 and the note, with no number (FR-020)', async ({ page }) => {
  await startWith(page, [['Sencha', 3]]);
  await typeAmount(page, 'Sencha', '50');
  const line = basketLine(page, 'Sencha');
  await expect(line.locator('.amount-input')).toHaveValue('12');
  await expect(line.locator('.line-note')).toHaveText('We do not have more of this in stock');
  await expect(basketCount(page)).toHaveText('12 items');
  const value = (await storedValue(page)) as { lines: { amount: number }[] };
  expect(value.lines[0]?.amount).toBe(12);
});

test('scenario 3: remove Sencha, only the teapot stays', async ({ page }) => {
  await startWith(page, [
    ['Sencha', 2],
    ['Cast-iron teapot', 1],
  ]);
  await basketLine(page, 'Sencha').locator('.remove').click();
  await expect(page.locator('li.basket-line h3')).toHaveText(['Cast-iron teapot']);
  await expect(page.locator('.total-price')).toHaveText(kc(1290));
  await expect(basketCount(page)).toHaveText('1 item');
  // The line is gone, so the focus goes to the heading.
  await expect(page.locator('main h2')).toBeFocused();
});

test('scenario 4: − is turned off at 1', async ({ page }) => {
  await startWith(page, [['Sencha', 2]]);
  const line = basketLine(page, 'Sencha');
  await line.locator('.amount-down').click();
  await expect(line.locator('.amount-input')).toHaveValue('1');
  await expect(basketLine(page, 'Sencha').locator('.amount-down')).toBeDisabled();
  await expect(basketCount(page)).toHaveText('1 item');
});

test('scenario 5: remove the last line, the basket is empty', async ({ page }) => {
  await startWith(page, [['Sencha', 1]]);
  await basketLine(page, 'Sencha').locator('.remove').click();
  await expect(page.locator('#basket-area')).toHaveText('Your basket is empty');
  await expect(basketCount(page)).toHaveText('0 items');
  expect(await storedValue(page)).toEqual({ v: 1, lines: [] });
});

test('an out-of-stock line has only Remove (FR-026)', async ({ page }) => {
  await startWith(page, [
    ['Gyokuro', 2],
    ['Sencha', 1],
  ]);
  const line = basketLine(page, 'Gyokuro');
  await expect(line).toHaveClass(/out-of-stock/);
  await expect(line.locator('button')).toHaveText(['Remove']);
  await expect(line.locator('input')).toHaveCount(0);
  await expect(line.locator('.stock')).toHaveText('Out of stock');
  await expect(page.locator('.total-price')).toHaveText(kc(189));
  await expect(basketCount(page)).toHaveText('3 items');
  await line.locator('.remove').click();
  await expect(basketLine(page, 'Gyokuro')).toHaveCount(0);
  await expect(basketCount(page)).toHaveText('1 item');
});

test('each change shows in under 1 s (SC-006)', async ({ page }) => {
  await startWith(page, [['Sencha', 1]]);
  const start = Date.now();
  await basketLine(page, 'Sencha').locator('.amount-up').click();
  await expect(page.locator('.total-price')).toHaveText(kc(378), { timeout: 1_000 });
  expect(Date.now() - start).toBeLessThan(1_000);
});
