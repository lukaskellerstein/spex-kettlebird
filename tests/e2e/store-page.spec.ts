// The store page in a real browser, on the shipped samples.
// Runs in Chromium and WebKit, at 360 px and 1280 px (playwright.config.ts).
import { expect, test } from '@playwright/test';

const GROUP_ORDER = ['Green tea', 'Black tea', 'Oolong tea', 'Herbal tea', 'Teapots and cups'];

test.beforeEach(async ({ page }) => {
  await page.goto('/');
});

test('shows the tea groups in the order of FR-002', async ({ page }) => {
  const shown = await page.locator('h2').allTextContents();
  for (const heading of ['Green tea', 'Black tea', 'Oolong tea', 'Herbal tea']) {
    expect(shown).toContain(heading);
  }
  const places = shown.map((h) => GROUP_ORDER.indexOf(h));
  expect(places).not.toContain(-1);
  expect(places).toEqual([...places].sort((a, b) => a - b));
});

test('every photo has the product name as alt, and loads (FR-012)', async ({ page }) => {
  const items = page.locator('li.product');
  const count = await items.count();
  expect(count).toBeGreaterThan(0);
  for (let i = 0; i < count; i++) {
    const item = items.nth(i);
    const name = (await item.locator('h3').textContent()) ?? '';
    const img = item.locator('img');
    await expect(img).toHaveAttribute('alt', name);
    await img.scrollIntoViewIfNeeded();
    await expect
      .poll(() => img.evaluate((el) => (el as HTMLImageElement).naturalWidth))
      .toBeGreaterThan(0);
  }
});

test('has no sideways scroll (FR-014, SC-006)', async ({ page }) => {
  const sizes = await page.evaluate(() => ({
    scrollWidth: document.documentElement.scrollWidth,
    innerWidth: window.innerWidth,
  }));
  expect(sizes.scrollWidth).toBeLessThanOrEqual(sizes.innerWidth);
});

test('one product for each row on a phone, several on a desktop', async ({ page }) => {
  const width = page.viewportSize()?.width ?? 0;
  const lefts = await page
    .locator('section.group')
    .evaluateAll((groups) =>
      groups.map((group) =>
        [...group.querySelectorAll('li.product')].map((li) =>
          Math.round(li.getBoundingClientRect().left),
        ),
      ),
    );
  if (width <= 360) {
    for (const group of lefts) {
      expect(new Set(group).size).toBe(1);
    }
  } else {
    expect(lefts.some((group) => new Set(group).size >= 2)).toBe(true);
  }
});

test('offers no form, and buttons only to add an in-stock product (FR-017, 002 FR-001)', async ({
  page,
}) => {
  await expect(page.locator('form')).toHaveCount(0);
  const buttons = page.locator('button');
  const count = await buttons.count();
  expect(count).toBeGreaterThan(0);
  await expect(page.locator('button:not(.add-to-basket)')).toHaveCount(0);
  for (let i = 0; i < count; i++) {
    const stock = buttons.nth(i).locator('xpath=ancestor::li[1]').locator('.stock');
    await expect(stock).toHaveText('In stock');
  }
});
