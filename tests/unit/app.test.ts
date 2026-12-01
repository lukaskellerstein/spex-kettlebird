import assert from 'node:assert/strict';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { after, before, describe, test } from 'node:test';
import { createApp } from '../../src/app.ts';
import { PATHS } from '../../src/config.ts';
import type { Database } from '../../src/db.ts';
import { testDatabase } from './helpers.ts';

/** Starts the app on a free port, for the tests in one describe block. */
function serve(makeDb: () => Database) {
  let server: Server;
  let base = '';
  const db = makeDb();
  before(async () => {
    server = createServer(createApp({ db, publicDir: PATHS.public }));
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  });
  after(() => new Promise<void>((resolve) => server.close(() => resolve())));
  return { db, get: (path: string, init?: RequestInit) => fetch(base + path, init) };
}

describe('the store page', () => {
  const app = serve(() => testDatabase());

  test('answers with HTML and the security headers', async () => {
    const res = await app.get('/');
    assert.equal(res.status, 200);
    assert.equal(res.headers.get('content-type'), 'text/html; charset=utf-8');
    assert.match(res.headers.get('content-security-policy') ?? '', /default-src 'none'/);
    assert.equal(res.headers.get('x-content-type-options'), 'nosniff');
  });

  test('shows the groups in order, then the products', async () => {
    const body = await (await app.get('/')).text();
    const positions = ['Green tea', 'Black tea', 'Oolong tea', 'Herbal tea', 'Teapots and cups'].map(
      (name) => body.indexOf(`-title">${name}</h2>`),
    );
    assert.ok(positions.every((position) => position > 0), 'every group has a heading');
    assert.deepEqual(positions, positions.toSorted((a, b) => a - b));
  });

  test('shows a photo, a text, a price and the stock for a product', async () => {
    const body = await (await app.get('/')).text();
    const card = body.slice(body.indexOf('data-product="assam"'));
    assert.match(card, /<img class="product-photo" src="\/photos\/\d+" alt="Assam"/);
    assert.match(card, /Strong and malty/);
    assert.match(card, /<span class="price">169 Kč<\/span>/);
    assert.match(card, /<span class="stock in">In stock<\/span>/);
  });

  test('marks a product with no stock as out of stock', async () => {
    const body = await (await app.get('/')).text();
    const card = body.slice(body.indexOf('data-product="keemun"'));
    assert.match(card, /<span class="stock out">Out of stock<\/span>/);
  });

  test('escapes text from the database', async () => {
    app.db
      .prepare("UPDATE products SET name = ?, description = ? WHERE slug = 'rooibos'")
      .run('<script>alert(1)</script>', 'Tom & "Jerry"');
    const body = await (await app.get('/')).text();
    assert.ok(!body.includes('<script>alert(1)</script>'));
    assert.ok(body.includes('&lt;script&gt;alert(1)&lt;/script&gt;'));
    assert.ok(body.includes('Tom &amp; &quot;Jerry&quot;'));
  });
});

describe('photos and files', () => {
  const app = serve(() => testDatabase());

  test('sends a photo with its type and a long cache time', async () => {
    const res = await app.get('/photos/1');
    assert.equal(res.status, 200);
    assert.equal(res.headers.get('content-type'), 'image/svg+xml');
    assert.match(res.headers.get('cache-control') ?? '', /immutable/);
    assert.match(await res.text(), /^<svg /);
  });

  test('sends the stylesheet and the icon', async () => {
    assert.equal((await app.get('/styles.css')).headers.get('content-type'), 'text/css; charset=utf-8');
    assert.equal((await app.get('/favicon.svg')).status, 200);
  });

  for (const path of [
    '/photos/9999',
    '/photos/abc',
    '/nope',
    '/package.json',
    '/%2e%2e/package.json',
    '/..%2fsrc%2fconfig.ts',
    '/..%2fseed%2fphotos%2fsencha.svg',
    '/%00',
    '/%E0%A4%A',
  ]) {
    test(`answers 404 for ${path}`, async () => {
      const res = await app.get(path);
      assert.equal(res.status, 404);
      assert.match(await res.text(), /We cannot find this page/);
    });
  }

  test('answers 405 for a POST', async () => {
    const res = await app.get('/', { method: 'POST' });
    assert.equal(res.status, 405);
    assert.equal(res.headers.get('allow'), 'GET, HEAD');
  });
});

describe('an empty store', () => {
  const app = serve(() => testDatabase({ seed: false }));

  test('says that there is nothing yet', async () => {
    const body = await (await app.get('/')).text();
    assert.match(body, /There is nothing in the store yet/);
  });
});

describe('a broken database', () => {
  const app = serve(() => {
    const db = testDatabase();
    db.exec('DROP TABLE products');
    return db;
  });

  test('answers 500 with a friendly page', async (t) => {
    t.mock.method(console, 'error', () => {});
    const res = await app.get('/');
    assert.equal(res.status, 500);
    assert.match(await res.text(), /Something went wrong/);
  });
});
