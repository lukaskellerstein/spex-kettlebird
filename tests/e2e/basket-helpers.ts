// Shared helpers for the basket browser tests. The e2e store loads the
// shipped samples (research B12): Sencha 12, Cast-iron teapot 3,
// Yixing clay teapot 1, Gyokuro 0, Porcelain cup 0.
import { expect, type Locator, type Page } from '@playwright/test';

export const STORAGE_KEY = 'kettlebird.basket';

/** A no-break space, as formatPrice writes it: "1 290 Kč". */
export const NBSP = String.fromCharCode(0xa0);

/** A price as the page shows it, for example kc(1290) → "1 290 Kč". */
export function kc(n: number): string {
  return `${String(n).replace(/\B(?=(\d{3})+(?!\d))/g, NBSP)}${NBSP}Kč`;
}

/** The product card on the store page, by its exact name. */
export function productCard(page: Page, name: string): Locator {
  return page.locator('li.product').filter({
    has: page.getByRole('heading', { level: 3, name, exact: true }),
  });
}

/** The product id of a product on the store page. */
export async function productId(page: Page, name: string): Promise<number> {
  const id = await productCard(page, name).getAttribute('id');
  expect(id).toMatch(/^product-\d+$/);
  return Number(id?.slice('product-'.length));
}

/** The ids of the sample products, read from the store page. */
export async function sampleIds(page: Page): Promise<Record<string, number>> {
  await page.goto('/');
  const ids: Record<string, number> = {};
  for (const name of [
    'Sencha',
    'Gyokuro',
    'Cast-iron teapot',
    'Yixing clay teapot',
    'Porcelain cup',
  ]) {
    ids[name] = await productId(page, name);
  }
  return ids;
}

/** Presses "Add to basket" on a product, and waits until the button works again. */
export async function addToBasket(page: Page, name: string): Promise<void> {
  const card = productCard(page, name);
  const button = card.locator('.add-to-basket');
  await button.click();
  await expect(card.locator('.basket-note')).not.toHaveText('');
  await expect(button).toBeEnabled();
}

/** The basket link count text. */
export function basketCount(page: Page): Locator {
  return page.locator('.basket-count');
}

export type StoredLine = { id: number; amount: number; name: string };

/** Puts a basket in localStorage. The page must be on the store's origin. */
export async function storeBasket(page: Page, lines: StoredLine[]): Promise<void> {
  await page.evaluate(([key, value]) => localStorage.setItem(key, value), [
    STORAGE_KEY,
    JSON.stringify({ v: 1, lines }),
  ] as const);
}

/** The parsed stored value, or null. */
export async function storedValue(page: Page): Promise<unknown> {
  const text = await page.evaluate((key) => localStorage.getItem(key), STORAGE_KEY);
  return text === null ? null : JSON.parse(text);
}

/** One line of the basket page, by product name. */
export function basketLine(page: Page, name: string): Locator {
  return page.locator('li.basket-line').filter({
    has: page.getByRole('heading', { level: 3, name, exact: true }),
  });
}

/** Opens the basket page and waits for the basket area to fill. */
export async function openBasket(page: Page): Promise<void> {
  await page.goto('/basket');
  await expect(page.locator('#basket-area > *')).not.toHaveCount(0);
}
