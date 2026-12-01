import { expect, test } from '@playwright/test';

test('groups show in order', async ({ page }) => {
  await page.goto('/');
  await expect(page.locator('main h2')).toHaveText([
    'Zelené čaje',
    'Černé čaje',
    'Oolongy',
    'Bylinné čaje',
    'Konvice a šálky',
  ]);
  await expect(page.locator('nav a')).toHaveText(['Zelené', 'Černé', 'Oolongy', 'Bylinné', 'Konvice a šálky']);
});

test('a tea in stock', async ({ page }) => {
  await page.goto('/');
  const card = page.locator('#sencha-kagoshima');
  await expect(card.locator('img')).toBeVisible();
  await expect(card.locator('img')).toHaveAttribute('alt', 'Sencha Kagoshima');
  await expect(card.locator('.product-name')).toHaveText('Sencha Kagoshima');
  await expect(card.locator('.product-description')).toHaveText('Svěží a travnatá, z jihu Japonska.');
  await expect(card.locator('.product-price')).toHaveText('100 g · 220 Kč');
  await expect(card.locator('.product-stock')).toHaveText('Skladem');
});

test('a tea out of stock', async ({ page }) => {
  await page.goto('/');
  const card = page.locator('#gyokuro');
  await expect(card).toHaveClass(/is-out-of-stock/);
  await expect(card.locator('.product-stock')).toHaveText('Není skladem');
  await expect(card.locator('img')).toHaveCSS('opacity', '0.5');
});

test('teaware has no weight', async ({ page }) => {
  await page.goto('/');
  await expect(page.locator('#litinova-konvice .product-price')).toHaveText('1 290 Kč');
});

test('Czech order inside a group', async ({ page }) => {
  await page.goto('/');
  await expect(page.locator('#zelene .product-name')).toHaveText(['Gunpowder', 'Gyokuro', 'Sencha Kagoshima']);
});

test('a menu link jumps to its group', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('link', { name: 'Konvice a šálky' }).click();
  await expect(page).toHaveURL(/#konvice-a-salky$/);
  await expect(page.locator('#konvice-a-salky')).toBeInViewport();
});

test('every photo loads', async ({ page }) => {
  await page.goto('/');
  await page.waitForLoadState('load');
  const images = page.locator('img');
  await expect(images).toHaveCount(13);
  const broken = await images.evaluateAll((imgs) =>
    (imgs as HTMLImageElement[]).filter((img) => !img.complete || img.naturalWidth === 0).map((img) => img.src),
  );
  expect(broken).toEqual([]);
});

// The owners swap in phone photos (4:3 or 3:4). The square frame must crop
// them, not squash them.
test('photos that are not square keep their shape', async ({ page }) => {
  await page.goto('/');
  await expect(page.locator('#sencha-kagoshima img')).toHaveCSS('object-fit', 'cover');
});

test('phone shows one column', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/');
  const phoneA = await page.locator('#gunpowder').boundingBox();
  const phoneB = await page.locator('#gyokuro').boundingBox();
  expect(phoneA!.x).toBe(phoneB!.x);

  await page.setViewportSize({ width: 1280, height: 800 });
  const wideA = await page.locator('#gunpowder').boundingBox();
  const wideB = await page.locator('#gyokuro').boundingBox();
  expect(wideA!.x).not.toBe(wideB!.x);
});

test('unknown path', async ({ page }) => {
  const response = await page.goto('/nope');
  expect(response!.status()).toBe(404);
  await expect(page.locator('h1')).toHaveText('Stránka nenalezena');
  await expect(page.getByRole('link', { name: 'Zpět do obchodu' })).toHaveAttribute('href', '/');
});
