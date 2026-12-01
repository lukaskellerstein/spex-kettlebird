// Story 1.2: the product page, photos and the shop stylesheet, through HTTP.

import assert from 'node:assert/strict';
import { request } from 'node:http';
import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { afterEach, describe, test } from 'node:test';
import { staticDir } from '../../src/app.ts';
import { addPhoto, seedDevCatalog } from '../../src/catalog/index.ts';
import type { StoreSettings } from '../../src/store/index.ts';
import { escapeHtml } from '../../src/web/kernel/index.ts';
import type { StartTestAppOptions, TestApp } from '../harness.ts';
import { insertTestProduct, insertTestUnit, startTestApp, testStoreSettings } from '../harness.ts';

const apps: TestApp[] = [];
afterEach(async () => {
  for (const app of apps.splice(0)) await app.close();
});

async function start(options: StartTestAppOptions = {}): Promise<TestApp> {
  const app = await startTestApp(options);
  apps.push(app);
  return app;
}

async function page(app: TestApp, pathname: string, status = 200): Promise<string> {
  const res = await app.get(pathname);
  assert.equal(res.status, status, pathname);
  assert.equal(res.headers.get('content-type'), 'text/html; charset=utf-8', pathname);
  return res.text();
}

// Sends the request-target exactly as given (fetch would normalise it).
function rawGet(app: TestApp, target: string): Promise<{ status: number; body: string }> {
  const { hostname, port } = new URL(app.url);
  return new Promise((resolve, reject) => {
    const req = request({ host: hostname, port, path: target }, (res) => {
      let body = '';
      res.setEncoding('utf8');
      res.on('data', (chunk: string) => {
        body += chunk;
      });
      res.on('end', () => resolve({ status: res.statusCode ?? 0, body }));
    });
    req.on('error', reject);
    req.end();
  });
}

function intlPrice(settings: StoreSettings, amount: number): string {
  return new Intl.NumberFormat(settings.locale, { style: 'currency', currency: settings.currency }).format(amount);
}

const yenSettings: StoreSettings = { currency: 'JPY', homeCountry: 'JP', locale: 'ja-JP', timeZone: 'Asia/Tokyo' };

// The listing's product links, in page order: [href, name as sent].
function listingLinks(body: string): [string, string][] {
  return [...body.matchAll(/<li><a href="(\/product\/[^"]*)">([^<]*)<\/a> <span>([^<]*)<\/span><\/li>/g)].map(
    (match) => [match[1] ?? '', match[2] ?? ''],
  );
}

// The listing's stock state for a product name (as sent).
function listingState(body: string, name: string): string | undefined {
  const match = [...body.matchAll(/<li><a href="[^"]*">([^<]*)<\/a> <span>([^<]*)<\/span><\/li>/g)].find(
    (candidate) => candidate[1] === name,
  );
  return match?.[2];
}

type PageUnit = { size: string | null; price: string; stock: string };

// The product page's units, in page order.
function pageUnits(body: string): PageUnit[] {
  return [
    ...body.matchAll(
      /<li>(?:<span class="size">([^<]*)<\/span> )?<span class="price">([^<]*)<\/span> <span class="stock">([^<]*)<\/span><\/li>/g,
    ),
  ].map((match) => ({ size: match[1] ?? null, price: match[2] ?? '', stock: match[3] ?? '' }));
}

function article(body: string): string {
  const found = /<article class="product">([\s\S]*?)<\/article>/.exec(body)?.[1];
  assert.ok(found !== undefined, 'the page has the product article');
  return found;
}

function assertNoInlineCode(body: string, label: string): void {
  assert.doesNotMatch(body, /\sstyle\s*=/i, `${label}: no style attribute`);
  assert.doesNotMatch(body, /<style/i, `${label}: no <style>`);
  assert.doesNotMatch(body, /<script/i, `${label}: no <script>`);
}

describe('E01 product page', () => {
  test('story 1.2 AC 3: the same 1250 unit shows 12.50 euro in de-DE and 1250 yen in ja-JP, as Intl formats them', async () => {
    const results: string[] = [];
    for (const settings of [testStoreSettings, yenSettings]) {
      const app = await start({ storeSettings: settings });
      const { slug } = insertTestProduct(app.db, { kind: 'green', name: 'Gyokuro', stock: 3, priceMinor: 1250 });
      const units = pageUnits(await page(app, `/product/${slug}`));
      assert.equal(units.length, 1);
      results.push(units[0]?.price ?? '');
    }
    assert.deepEqual(results, [intlPrice(testStoreSettings, 12.5), intlPrice(yenSettings, 1250)]);
    assert.deepEqual(results, ['12,50 €', '￥1,250']);
  });

  test('story 1.2 AC 4: every listing link opens a page with the name, photo, short text, and each unit with price and stock', async () => {
    const app = await start();
    seedDevCatalog(app.db);
    const listing = await page(app, '/');
    const links = listingLinks(listing);
    const visible = app.db
      .prepare('SELECT id, slug, name, short_text FROM products WHERE hidden = 0')
      .all() as { id: number; slug: string; name: string; short_text: string }[];
    assert.equal(links.length, visible.length);
    const formatEuro = (minor: number) => intlPrice(testStoreSettings, minor / 100);

    for (const [href, listedName] of links) {
      const product = visible.find((candidate) => escapeHtml(candidate.name) === listedName);
      assert.ok(product, listedName);
      const body = await page(app, href);
      const main = article(body);
      assert.match(main, new RegExp(`^\\n<h1>${escapeRegExp(escapeHtml(product.name))}</h1>\\n`), product.name);
      assert.ok(body.includes(`<title>${escapeHtml(product.name)} | Kettlebird</title>`));
      const img = new RegExp(`<img src="(/photos/[1-9][0-9]*-[0-9a-f]{8}\\.png)" alt="${escapeRegExp(escapeHtml(product.name))}">`);
      const src = img.exec(main)?.[1];
      assert.ok(src, `${product.name} has a photo`);
      const photo = await app.get(src);
      assert.equal(photo.status, 200, src);
      assert.equal(photo.headers.get('content-type'), 'image/png');
      await photo.arrayBuffer();
      assert.notEqual(product.short_text, '');
      assert.ok(main.includes(`<p>${escapeHtml(product.short_text)}</p>`), `${product.name} short text`);

      const units = app.db
        .prepare('SELECT price_minor, stock FROM sellable_units WHERE product_id = ? ORDER BY id')
        .all(product.id) as { price_minor: number; stock: number }[];
      assert.deepEqual(
        pageUnits(main),
        units.map((unit) => ({
          size: null,
          price: formatEuro(unit.price_minor),
          stock: unit.stock > 0 ? 'In stock' : 'Out of stock',
        })),
        product.name,
      );
      assert.ok(main.includes('<p><a href="/">Back to the shop</a></p>'));
    }
  });

  test('story 1.2 AC 5: two units both show with their own price and stock, and "100 g" sits next to its price', async () => {
    const app = await start();
    const { productId, slug } = insertTestProduct(app.db, { kind: 'oolong', name: 'Milk Oolong', stock: 4, priceMinor: 990 });
    insertTestUnit(app.db, productId, { priceMinor: 1750, stock: 0, sizeLabel: '100 g' });
    const body = await page(app, `/product/${slug}`);
    assert.deepEqual(pageUnits(body), [
      { size: null, price: intlPrice(testStoreSettings, 9.9), stock: 'In stock' },
      { size: '100 g', price: intlPrice(testStoreSettings, 17.5), stock: 'Out of stock' },
    ]);
    assert.ok(body.includes(`<span class="size">100 g</span> <span class="price">${intlPrice(testStoreSettings, 17.5)}</span>`));
    assert.equal(body.match(/<span class="size">/g)?.length, 1, 'only the labelled unit shows a size');
  });

  test('story 1.2 AC 6: for every seed product the listing and the page show the same stock state', async () => {
    const app = await start();
    seedDevCatalog(app.db);
    const listing = await page(app, '/');
    const products = app.db
      .prepare(
        `SELECT p.slug, p.name, u.stock FROM products p JOIN sellable_units u ON u.product_id = p.id
          WHERE p.hidden = 0 ORDER BY p.id`,
      )
      .all() as { slug: string; name: string; stock: number }[];
    assert.ok(products.some((product) => product.stock === 0), 'a seed unit has stock 0');
    for (const product of products) {
      const units = pageUnits(await page(app, `/product/${product.slug}`));
      assert.equal(units.length, 1, `${product.name}: each seed product has one unit`);
      const listed = listingState(listing, escapeHtml(product.name));
      assert.equal(units[0]?.stock, listed, product.name);
      if (product.stock === 0) assert.equal(listed, 'Out of stock', product.name);
      else assert.equal(listed, 'In stock', product.name);
    }
  });

  test('story 1.2 AC 7: a hidden product and an unknown slug answer 404 with the not-found page, and the hidden name appears nowhere', async () => {
    const app = await start();
    seedDevCatalog(app.db);
    insertTestProduct(app.db, { kind: 'herbal', name: 'Secret Mint & "Co"', stock: 9, hidden: true, slug: 'secret-mint' });
    const hidden = app.db.prepare('SELECT slug, name FROM products WHERE hidden = 1').all() as { slug: string; name: string }[];
    assert.ok(hidden.length >= 2);
    const allHiddenNames = hidden.map((product) => product.name);
    for (const target of [...hidden.map((product) => `/product/${product.slug}`), '/product/no-such-tea', '/product/%E0%A4%A']) {
      const res = await rawGet(app, target);
      assert.equal(res.status, 404, target);
      assert.match(res.body, /<h1>Page not found<\/h1>/, target);
      for (const name of allHiddenNames) {
        assert.ok(!res.body.includes(name), `${target}: ${name} absent`);
        assert.ok(!res.body.includes(escapeHtml(name)), `${target}: ${name} absent, escaped`);
      }
    }
  });

  test('story 1.2 AC 8: a photo answers with the stored bytes, the type from the bytes, its length and the three headers; HEAD sends headers only', async () => {
    const app = await start();
    seedDevCatalog(app.db);
    const stored = app.db
      .prepare(
        `SELECT ph.id, ph.sha256, ph.bytes FROM photos ph JOIN products p ON p.id = ph.product_id
          WHERE p.hidden = 0 ORDER BY ph.id LIMIT 1`,
      )
      .get() as { id: number; sha256: string; bytes: Uint8Array };
    const url = `/photos/${stored.id}-${stored.sha256.slice(0, 8)}.png`;

    const res = await app.get(url);
    assert.equal(res.status, 200);
    assert.equal(res.headers.get('content-type'), 'image/png');
    assert.equal(res.headers.get('content-length'), String(stored.bytes.byteLength));
    assert.equal(res.headers.get('cache-control'), 'public, max-age=31536000, immutable');
    assert.equal(res.headers.get('x-content-type-options'), 'nosniff');
    assert.equal(res.headers.get('content-security-policy'), "default-src 'none'; sandbox");
    assert.deepEqual(Buffer.from(await res.arrayBuffer()), Buffer.from(stored.bytes));

    const head = await app.get(url, { method: 'HEAD' });
    assert.equal(head.status, 200);
    assert.equal(head.headers.get('content-type'), 'image/png');
    assert.equal(head.headers.get('content-length'), String(stored.bytes.byteLength));
    assert.equal(head.headers.get('content-security-policy'), "default-src 'none'; sandbox");
    assert.equal((await head.arrayBuffer()).byteLength, 0);

    // Photos are rows in the data file: the temp folder holds the data file and SQLite's own files only.
    const base = path.basename(app.dataFile);
    const allowed = new Set([base, `${base}-wal`, `${base}-shm`]);
    for (const file of readdirSync(path.dirname(app.dataFile))) assert.ok(allowed.has(file), `unexpected file ${file}`);
  });

  test('story 1.2 AC 8: the type is the stored one: a JPEG is served as .jpg and image/jpeg, a WebP as .webp', async () => {
    const app = await start();
    const { productId } = insertTestProduct(app.db, { kind: 'teaware', name: 'Kyusu', stock: 1 });
    const jpeg = addPhoto(app.db, productId, Uint8Array.from([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3]));
    const webp = addPhoto(app.db, productId, new TextEncoder().encode('RIFF\x10\x00\x00\x00WEBPVP8 '));
    assert.ok(jpeg.ok && webp.ok);
    const jpegUrl = `/photos/${jpeg.photo.id}-${jpeg.photo.sha256.slice(0, 8)}`;
    const ok = await app.get(`${jpegUrl}.jpg`);
    assert.equal(ok.status, 200);
    assert.equal(ok.headers.get('content-type'), 'image/jpeg');
    await ok.arrayBuffer();
    const webpRes = await app.get(`/photos/${webp.photo.id}-${webp.photo.sha256.slice(0, 8)}.webp`);
    assert.equal(webpRes.status, 200);
    assert.equal(webpRes.headers.get('content-type'), 'image/webp');
    await webpRes.arrayBuffer();
    for (const wrong of [`${jpegUrl}.png`, `${jpegUrl}.webp`]) assert.equal((await rawGet(app, wrong)).status, 404, wrong);
  });

  test('story 1.2 AC 8: a wrong hash, an unknown id, a wrong extension or a malformed name answers 404', async () => {
    const app = await start();
    seedDevCatalog(app.db);
    const { id, sha256 } = app.db.prepare('SELECT id, sha256 FROM photos ORDER BY id LIMIT 1').get() as {
      id: number;
      sha256: string;
    };
    const hash8 = sha256.slice(0, 8);
    const wrongHash = hash8 === '00000000' ? '11111111' : '00000000';
    for (const target of [
      `/photos/${id}-${wrongHash}.png`,
      `/photos/${id}-${sha256.slice(1, 9)}.png`,
      `/photos/99999-${hash8}.png`,
      `/photos/${id}-${hash8}.jpg`,
      `/photos/${id}-${hash8}.gif`,
      `/photos/${id}-${hash8.toUpperCase()}.png`,
      `/photos/0${id}-${hash8}.png`,
      `/photos/0-${hash8}.png`,
      `/photos/${id}-${hash8.slice(0, 7)}.png`,
      `/photos/${id}-${hash8}`,
      `/photos/${id}.png`,
      `/photos/${id}-${hash8}.png/x`,
      `/photos/99999999999999999-${hash8}.png`,
      '/photos/',
      '/photos/%E0%A4%A',
    ]) {
      const res = await rawGet(app, target);
      assert.equal(res.status, 404, target);
      assert.match(res.body, /<h1>Page not found<\/h1>/, target);
    }
  });

  test('story 1.2 AC 8: a hidden product\'s photo is still served by id and hash (story Notes assumption)', async () => {
    const app = await start();
    seedDevCatalog(app.db);
    const { id, sha256 } = app.db
      .prepare('SELECT ph.id, ph.sha256 FROM photos ph JOIN products p ON p.id = ph.product_id WHERE p.hidden = 1')
      .get() as { id: number; sha256: string };
    const res = await app.get(`/photos/${id}-${sha256.slice(0, 8)}.png`);
    assert.equal(res.status, 200);
    await res.arrayBuffer();
  });

  test('story 1.2 AC 9: the listing, a product page, the 404 page and the 500 page link the shop stylesheet and carry no inline code', async () => {
    const app = await start({
      routes: (router) => {
        router.get(
          '/test/boom',
          () => {
            throw new Error('boom');
          },
          { label: 'system' },
        );
      },
    });
    seedDevCatalog(app.db);
    const [firstLink] = listingLinks(await page(app, '/'));
    assert.ok(firstLink);
    const bodies: [string, string][] = [
      ['listing', await page(app, '/')],
      ['product page', await page(app, firstLink[0])],
      ['unknown product', await page(app, '/product/nope', 404)],
      ['unknown path', await page(app, '/nope', 404)],
      ['error page', await page(app, '/test/boom', 500)],
    ];
    for (const [label, body] of bodies) {
      assert.match(body, /<head>[\s\S]*<link rel="stylesheet" href="\/static\/shop\.css">[\s\S]*<\/head>/, label);
      assertNoInlineCode(body, label);
    }

    const css = await app.get('/static/shop.css');
    assert.equal(css.status, 200);
    assert.equal(css.headers.get('content-type'), 'text/css; charset=utf-8');
    assert.equal(css.headers.get('cache-control'), 'no-cache');
    assert.equal(css.headers.get('x-content-type-options'), 'nosniff');
    const etag = css.headers.get('etag');
    assert.match(etag ?? '', /^"[0-9a-f]{16}"$/);
    assert.equal(await css.text(), readFileSync(path.join(staticDir, 'shop.css'), 'utf8'));

    const cached = await app.get('/static/shop.css', { headers: { 'If-None-Match': etag ?? '' } });
    assert.equal(cached.status, 304);
    assert.equal(await cached.text(), '');

    for (const target of ['/static/nope.css', '/static/..%2Fapp.ts', '/static/', '/static/../app.ts']) {
      assert.equal((await rawGet(app, target)).status, 404, target);
    }
  });

  test('story 1.2 AC 9, 10: the stylesheet loads nothing from outside and keeps images inside the screen', () => {
    const css = readFileSync(path.join(staticDir, 'shop.css'), 'utf8');
    assert.doesNotMatch(css, /url\(|@import|https?:/i, 'no external or linked resources');
    assert.match(css, /img\s*\{[^}]*max-width:\s*100%/);
    assert.match(css, /img\s*\{[^}]*height:\s*auto/);
    // No fixed width wider than a 360 px phone screen (media query conditions aside).
    const declarations = css.replace(/@media[^{]*\{/g, '');
    for (const match of declarations.matchAll(/(?<![-\w])(?:min-)?width:\s*(\d+(?:\.\d+)?)(px|rem|em)/g)) {
      const pixels = Number(match[1]) * (match[2] === 'px' ? 1 : 16);
      assert.ok(pixels <= 360, `fixed width ${match[0]}`);
    }
  });

  test('story 1.2: a product with no photo, no short text and no unit shows no image, no text paragraph and one out-of-stock line', async () => {
    const app = await start();
    const { slug } = insertTestProduct(app.db, { kind: 'teaware', name: 'Bare Tray', stock: null });
    const main = article(await page(app, `/product/${slug}`));
    assert.doesNotMatch(main, /<img/);
    assert.equal(main.match(/Out of stock/g)?.length, 1);
    assert.ok(main.includes('<p class="stock">Out of stock</p>'));
    assert.doesNotMatch(main, /<ul/);
    assert.deepEqual(main.match(/<p[ >][^\n]*/g), ['<p class="stock">Out of stock</p>', '<p><a href="/">Back to the shop</a></p>']);
  });

  test('story 1.2: hostile text in a name or short text is escaped on the listing and the page, and never runs', async () => {
    const app = await start();
    const hostile = '<script>alert(1)</script> & "x"';
    const { productId, slug } = insertTestProduct(app.db, { kind: 'black', name: hostile, shortText: hostile, stock: 2 });
    addPhoto(app.db, productId, Uint8Array.from([0xff, 0xd8, 0xff, 0xe0]));
    const escaped = '&lt;script&gt;alert(1)&lt;/script&gt; &amp; &quot;x&quot;';
    const listing = await page(app, '/');
    assert.ok(listing.includes(`>${escaped}</a>`));
    const body = await page(app, `/product/${slug}`);
    assert.ok(body.includes(`<h1>${escaped}</h1>`));
    assert.ok(body.includes(`<p>${escaped}</p>`));
    assert.ok(body.includes(`alt="${escaped}"`));
    assert.ok(body.includes(`<title>${escaped} | Kettlebird</title>`));
    for (const [label, text] of [
      ['listing', listing],
      ['page', body],
    ] as const) {
      assertNoInlineCode(text, label);
    }
  });

  test('story 1.2: a stock or price change shows on the next page load', async () => {
    const app = await start();
    const { slug, unitId } = insertTestProduct(app.db, { kind: 'green', name: 'Bancha', stock: 0, priceMinor: 500 });
    assert.deepEqual(pageUnits(await page(app, `/product/${slug}`)), [
      { size: null, price: intlPrice(testStoreSettings, 5), stock: 'Out of stock' },
    ]);
    app.db.prepare('UPDATE sellable_units SET stock = 2, price_minor = 650 WHERE id = ?').run(unitId);
    assert.deepEqual(pageUnits(await page(app, `/product/${slug}`)), [
      { size: null, price: intlPrice(testStoreSettings, 6.5), stock: 'In stock' },
    ]);
  });
});

function escapeRegExp(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}
