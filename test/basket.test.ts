import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { createServer, request, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { DatabaseSync } from 'node:sqlite';
import { after, afterEach, before, beforeEach, describe, test } from 'node:test';
import {
  BASKET_MAX_AGE,
  MAX_LINES,
  addItem,
  basketLines,
  basketSetCookie,
  itemCount,
  parseBasket,
  readBasketCookie,
  removeItem,
  serializeBasket,
  setQuantity,
  type Basket,
} from '../src/basket.ts';
import { getProductsByIds, listGroups } from '../src/catalog.ts';
import { openDb, type SeedProduct } from '../src/db.ts';
import { renderBasketPage, renderCatalogPage } from '../src/render.ts';
import { createApp } from '../src/server.ts';

const tmp = mkdtempSync(join(tmpdir(), 'kettlebird-basket-test-'));
after(() => rmSync(tmp, { recursive: true, force: true }));

let seedCounter = 0;
function dbWith(products: SeedProduct[]): DatabaseSync {
  const seedPath = join(tmp, `seed-${seedCounter++}.json`);
  writeFileSync(seedPath, JSON.stringify(products));
  return openDb({ path: ':memory:', seedPath });
}

function product(overrides: Partial<SeedProduct>): SeedProduct {
  return {
    kind: 'green',
    name: 'Test tea',
    description: 'A tea for tests.',
    image: 'sencha.svg',
    price_halere: 10000,
    stock: 5,
    ...overrides,
  };
}

/** Replaces the no-break spaces Intl uses with plain spaces. */
const plain = (s: string): string => s.replace(/[  ]/g, ' ');

const basketOf = (entries: [number, number][]): Basket => new Map(entries);

describe('parseBasket / serializeBasket', () => {
  test('round-trips ids and amounts in order', () => {
    const basket = parseBasket('2:1.5:3');
    assert.deepEqual([...basket], [
      [2, 1],
      [5, 3],
    ]);
    assert.equal(serializeBasket(basket), '2:1.5:3');
    assert.deepEqual(parseBasket(serializeBasket(basket)), basket);
  });

  test('no cookie or empty cookie is an empty basket', () => {
    assert.equal(parseBasket(undefined).size, 0);
    assert.equal(parseBasket('').size, 0);
    assert.equal(serializeBasket(new Map()), '');
  });

  test('tampered parts are dropped, good parts kept', () => {
    assert.equal(parseBasket('<script>,x:y').size, 0);
    assert.deepEqual([...parseBasket('<script>.2:1.x:y.3:-1.4:0.0:5.5:2,5.6:abc.7:1e3.8:2')], [
      [2, 1],
      [8, 2],
    ]);
  });

  test('a duplicate id keeps the first amount', () => {
    assert.deepEqual([...parseBasket('2:1.2:9')], [[2, 1]]);
  });

  test('keeps at most MAX_LINES lines', () => {
    const value = Array.from({ length: MAX_LINES + 10 }, (_, i) => `${i + 1}:1`).join('.');
    assert.equal(parseBasket(value).size, MAX_LINES);
  });

  test('readBasketCookie finds the basket among other cookies', () => {
    assert.equal(readBasketCookie('a=1; basket=2:1.3:4; b=2'), '2:1.3:4');
    assert.equal(readBasketCookie('a=1'), undefined);
    assert.equal(readBasketCookie(undefined), undefined);
  });

  test('Set-Cookie is HttpOnly, SameSite=Lax, Path=/, long Max-Age; empty basket clears it', () => {
    const set = basketSetCookie(basketOf([[2, 1]]));
    assert.match(set, /^basket=2:1;/);
    assert.match(set, /HttpOnly/);
    assert.match(set, /SameSite=Lax/);
    assert.match(set, /Path=\//);
    assert.match(set, new RegExp(`Max-Age=${BASKET_MAX_AGE}`));
    assert.equal(BASKET_MAX_AGE, 400 * 24 * 60 * 60);
    assert.match(basketSetCookie(new Map()), /^basket=; Max-Age=0;/);
  });
});

describe('basket rules', () => {
  const tea = { id: 2, stock: 7 };

  test('add in stock puts one in; add again makes it 2, still one line', () => {
    const one = addItem(new Map(), tea);
    assert.deepEqual([...one], [[2, 1]]);
    const two = addItem(one, tea);
    assert.deepEqual([...two], [[2, 2]]);
  });

  test('add at the cap changes nothing', () => {
    const full = basketOf([[2, 7]]);
    assert.deepEqual([...addItem(full, tea)], [[2, 7]]);
  });

  test('add an out-of-stock or unknown product changes nothing', () => {
    assert.equal(addItem(new Map(), { id: 7, stock: 0 }).size, 0);
    assert.equal(addItem(new Map(), undefined).size, 0);
  });

  test('add does not open a line past MAX_LINES', () => {
    const full: Basket = new Map(Array.from({ length: MAX_LINES }, (_, i) => [i + 100, 1] as [number, number]));
    assert.equal(addItem(full, tea).size, MAX_LINES);
  });

  test('set amount: 3 is 3, above stock is the stock, 0 removes', () => {
    const basket = basketOf([[2, 1]]);
    assert.deepEqual([...setQuantity(basket, 2, tea, 3)], [[2, 3]]);
    assert.deepEqual([...setQuantity(basket, 2, tea, 20)], [[2, 7]]);
    assert.equal(setQuantity(basket, 2, tea, 0).size, 0);
  });

  test('set amount with a bad number changes nothing', () => {
    const basket = basketOf([[2, 1]]);
    for (const bad of [-1, 2.5, Number.NaN]) {
      assert.deepEqual([...setQuantity(basket, 2, tea, bad)], [[2, 1]]);
    }
  });

  test('set amount of an unknown product drops it; of a sold-out product keeps the line', () => {
    assert.equal(setQuantity(basketOf([[99, 1]]), 99, undefined, 2).size, 0);
    assert.deepEqual([...setQuantity(basketOf([[3, 2]]), 3, { id: 3, stock: 0 }, 1)], [[3, 2]]);
  });

  test('remove takes the line out; removing a missing line is harmless', () => {
    assert.equal(removeItem(basketOf([[2, 4]]), 2).size, 0);
    assert.deepEqual([...removeItem(basketOf([[2, 4]]), 9)], [[2, 4]]);
  });

  test('itemCount sums the amounts', () => {
    assert.equal(itemCount(basketOf([[1, 2], [3, 4]])), 6);
    assert.equal(itemCount(new Map()), 0);
  });
});

describe('basketLines', () => {
  const db = dbWith([
    product({ name: 'Dragon Well', price_halere: 45000, stock: 7 }),
    product({ kind: 'teaware', name: 'Cups', price_halere: 34950, stock: 12 }),
    product({ kind: 'oolong', name: 'Sold out', price_halere: 69000, stock: 0 }),
  ]);

  test('getProductsByIds returns fresh rows and skips unknown ids', () => {
    const found = getProductsByIds(db, [1, 3, 99, 1]);
    assert.deepEqual([...found.keys()].sort(), [1, 3]);
    assert.equal(found.get(1)?.name, 'Dragon Well');
    assert.equal(getProductsByIds(db, []).size, 0);
  });

  test('line totals and the total are price × amount summed', () => {
    const view = basketLines(db, basketOf([[1, 2], [2, 3]]));
    assert.deepEqual(
      view.lines.map((l) => [l.product.name, l.quantity, l.lineTotalHalere]),
      [
        ['Dragon Well', 2, 90000],
        ['Cups', 3, 104850],
      ],
    );
    assert.equal(view.totalHalere, 90000 + 104850);
    assert.equal(plain(renderBasketPage(view.lines, view.totalHalere, 5)).includes('1 948,50 Kč'), true);
  });

  test('a sold-out line stays, marked, and is left out of the total', () => {
    const view = basketLines(db, basketOf([[1, 1], [3, 2]]));
    const soldOut = view.lines.find((l) => l.product.id === 3)!;
    assert.equal(soldOut.inStock, false);
    assert.equal(soldOut.lineTotalHalere, 0);
    assert.equal(view.totalHalere, 45000);
    assert.deepEqual([...view.cleaned], [
      [1, 1],
      [3, 2],
    ]);
    const html = renderBasketPage(view.lines, view.totalHalere, 3);
    assert.match(html, /Out of stock/);
    assert.match(html, /action="\/basket\/remove"[\s\S]*value="3"/);
  });

  test('unknown ids are dropped and amounts above stock are capped', () => {
    const view = basketLines(db, basketOf([[99, 1], [1, 20]]));
    assert.deepEqual([...view.cleaned], [[1, 7]]);
    assert.equal(view.lines[0]?.atCap, true);
    assert.match(renderBasketPage(view.lines, view.totalHalere, 7), /Only 7 in stock/);
  });

  test('catalog shows add buttons only on in-stock cards, and "In basket: n"', () => {
    const html = renderCatalogPage(listGroups(db), basketOf([[1, 2]]));
    assert.match(html, /id="product-1"[\s\S]*?In basket: 2[\s\S]*?Add to basket/);
    const soldOutCard = /<li class="product out-of-stock"[\s\S]*?<\/li>/.exec(html)?.[0] ?? '';
    assert.ok(soldOutCard.includes('Sold out'));
    assert.doesNotMatch(soldOutCard, /Add to basket/);
    assert.match(html, /Basket \(2\)/);
  });

  test('basket page escapes product names', () => {
    const evil = dbWith([product({ name: '<script>alert(1)</script>' })]);
    const view = basketLines(evil, basketOf([[1, 1]]));
    const html = renderBasketPage(view.lines, view.totalHalere, 1);
    assert.doesNotMatch(html, /<script>/);
    assert.match(html, /&lt;script&gt;/);
  });
});

describe('basket over HTTP', () => {
  let server: Server;
  let base: string;
  let db: DatabaseSync;

  beforeEach(async () => {
    db = dbWith([
      product({ name: 'Sencha', stock: 18 }),
      product({ name: 'Dragon Well', price_halere: 45000, stock: 7 }),
      product({ kind: 'oolong', name: 'Oriental Beauty', price_halere: 69000, stock: 0 }),
      product({ kind: 'teaware', name: 'Cups', price_halere: 34950, stock: 12 }),
    ]);
    server = createServer(createApp(db));
    await new Promise<void>((done) => server.listen(0, '127.0.0.1', done));
    base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  });
  afterEach(() => new Promise<void>((done) => server.close(() => done())));

  interface Reply {
    status: number;
    headers: Record<string, string | string[] | undefined>;
    body: string;
    cookie: string | undefined;
  }

  function send(
    method: string,
    path: string,
    options: { cookie?: string; body?: string; headers?: Record<string, string> } = {},
  ): Promise<Reply> {
    return new Promise((done, fail) => {
      const { hostname, port } = new URL(base);
      const headers: Record<string, string> = { ...options.headers };
      if (options.cookie !== undefined) headers.Cookie = `basket=${options.cookie}`;
      if (options.body !== undefined) {
        headers['Content-Type'] ??= 'application/x-www-form-urlencoded';
        headers['Content-Length'] = String(Buffer.byteLength(options.body));
      }
      const req = request({ hostname, port, path, method, headers }, (res) => {
        let body = '';
        res.setEncoding('utf8');
        res.on('data', (c: string) => (body += c));
        res.on('end', () => {
          const set = res.headers['set-cookie']?.[0];
          const cookie = set === undefined ? undefined : /^basket=([^;]*)/.exec(set)?.[1];
          done({ status: res.statusCode ?? 0, headers: res.headers, body, cookie });
        });
      });
      req.on('error', fail);
      req.end(options.body);
    });
  }

  const post = (path: string, body: string, cookie?: string, headers?: Record<string, string>) =>
    send('POST', path, { body, cookie, headers });

  test('add in-stock: amount +1, 303 back to the card, header shows count', async () => {
    const res = await post('/basket/add', 'id=2');
    assert.equal(res.status, 303);
    assert.equal(res.headers.location, '/#product-2');
    assert.equal(res.cookie, '2:1');
    const set = String(res.headers['set-cookie']);
    assert.match(set, /HttpOnly/);
    assert.match(set, /SameSite=Lax/);
    const page = await send('GET', '/', { cookie: res.cookie });
    assert.match(page.body, /Basket \(1\)/);
    assert.match(page.body, /In basket: 1/);
  });

  test('add again: amount 2, one line', async () => {
    const res = await post('/basket/add', 'id=2', '2:1');
    assert.equal(res.cookie, '2:2');
  });

  test('add at the cap: unchanged, basket says "Only n in stock"', async () => {
    const res = await post('/basket/add', 'id=2', '2:7');
    assert.equal(res.status, 303);
    assert.equal(res.cookie, '2:7');
    const page = await send('GET', '/basket', { cookie: res.cookie });
    assert.match(page.body, /Only 7 in stock/);
  });

  test('amount above stock is set to the stock', async () => {
    const res = await post('/basket/update', 'id=2&quantity=20', '2:1');
    assert.equal(res.status, 303);
    assert.equal(res.headers.location, '/basket');
    assert.equal(res.cookie, '2:7');
  });

  test('sold out later: line shown "Out of stock", not in the total, can be removed', async () => {
    db.prepare('UPDATE products SET stock = 0 WHERE id = 2').run();
    const page = await send('GET', '/basket', { cookie: '2:2.4:1' });
    assert.equal(page.status, 200);
    assert.match(page.body, /Dragon Well[\s\S]*Out of stock/);
    assert.match(plain(page.body), /class="total-price">349,50 Kč/);
    const removed = await post('/basket/remove', 'id=2', '2:2.4:1');
    assert.equal(removed.cookie, '4:1');
  });

  test('add out-of-stock: unchanged; catalog card has no add button', async () => {
    const res = await post('/basket/add', 'id=3', '2:1');
    assert.equal(res.status, 303);
    assert.equal(res.cookie, '2:1');
    const page = await send('GET', '/');
    const card = /<li[^>]*id="product-3"[\s\S]*?<\/li>/.exec(page.body)?.[0] ?? '';
    assert.match(card, /Oriental Beauty/);
    assert.doesNotMatch(card, /Add to basket/);
  });

  test('change amount, amount 0, and remove', async () => {
    assert.equal((await post('/basket/update', 'id=2&quantity=3', '2:1.4:1')).cookie, '2:3.4:1');
    assert.equal((await post('/basket/update', 'id=2&quantity=0', '2:1.4:1')).cookie, '4:1');
    assert.equal((await post('/basket/remove', 'id=4', '2:1.4:1')).cookie, '2:1');
  });

  test('removing the last line clears the cookie', async () => {
    const res = await post('/basket/remove', 'id=2', '2:1');
    assert.equal(res.cookie, '');
    assert.match(String(res.headers['set-cookie']), /Max-Age=0/);
  });

  test('bad amount: unchanged, 303', async () => {
    for (const q of ['-1', 'abc', '2.5', '', '1e2']) {
      const res = await post('/basket/update', `id=2&quantity=${encodeURIComponent(q)}`, '2:1');
      assert.equal(res.status, 303, q);
      assert.equal(res.cookie, '2:1', q);
    }
  });

  test('bad or unknown id in the form: unchanged, no crash', async () => {
    for (const body of ['id=99', 'id=abc', 'id=-1', '', 'id=2.5']) {
      const res = await post('/basket/add', body, '2:1');
      assert.equal(res.status, 303, body);
      assert.equal(res.cookie, '2:1', body);
    }
    const unknown = await post('/basket/add', 'id=99', '2:1');
    assert.equal(unknown.status, 303);
    assert.equal(unknown.headers.location, '/');
  });

  test('unknown product in the cookie is dropped from it', async () => {
    const page = await send('GET', '/', { cookie: '99:1.2:1' });
    assert.equal(page.status, 200);
    assert.equal(page.cookie, '2:1');
    assert.match(page.body, /Basket \(1\)/);
  });

  test('tampered cookie is treated as empty and cleaned, never an error', async () => {
    const page = await send('GET', '/basket', { cookie: '<script>,x:y' });
    assert.equal(page.status, 200);
    assert.match(page.body, /Your basket is empty/);
    assert.equal(page.cookie, '');
    const after = await post('/basket/add', 'id=2', '<script>,x:y');
    assert.equal(after.cookie, '2:1');
  });

  test('a clean cookie is not re-sent on GET', async () => {
    const page = await send('GET', '/', { cookie: '2:1' });
    assert.equal(page.headers['set-cookie'], undefined);
  });

  test('empty basket: /basket says so, with a link to the store', async () => {
    const page = await send('GET', '/basket');
    assert.equal(page.status, 200);
    assert.match(page.body, /Your basket is empty/);
    assert.match(page.body, /<a href="\/">Back to the store<\/a>/);
    assert.match(page.body, /Basket \(0\)/);
  });

  test('basket page shows lines, line totals and the total with the shipping note', async () => {
    const page = plain((await send('GET', '/basket', { cookie: '2:2.4:1' })).body);
    assert.match(page, /Dragon Well/);
    assert.match(page, /class="num line-total">900 Kč/);
    assert.match(page, /class="total-price">1 249,50 Kč/);
    assert.match(page, /Shipping is added at checkout/);
    assert.match(page, /Basket \(3\)/);
  });

  test('body over 1 KB: 413, basket unchanged', async () => {
    const res = await post('/basket/add', `id=2&pad=${'x'.repeat(1100)}`, '2:1');
    assert.equal(res.status, 413);
    assert.equal(res.headers['set-cookie'], undefined);
  });

  test('cross-site post: 403, basket unchanged', async () => {
    const res = await post('/basket/add', 'id=2', '2:1', { Origin: 'https://evil.example' });
    assert.equal(res.status, 403);
    assert.equal(res.headers['set-cookie'], undefined);
  });

  test('same-origin post with an Origin header is accepted', async () => {
    const { host } = new URL(base);
    const res = await post('/basket/add', 'id=2', undefined, { Origin: `http://${host}` });
    assert.equal(res.status, 303);
    assert.equal(res.cookie, '2:1');
  });

  test('unknown POST path is 405, and GET on a basket action is 405', async () => {
    const res = await post('/nope', 'id=2');
    assert.equal(res.status, 405);
    assert.equal(res.headers['set-cookie'], undefined);
    assert.equal((await send('GET', '/basket/add')).status, 405);
    assert.equal((await send('PUT', '/basket/add', { body: 'id=2' })).status, 405);
  });

  test('server keeps working after bad basket requests', async () => {
    await post('/basket/add', 'x'.repeat(5000));
    assert.equal((await send('GET', '/')).status, 200);
  });
});
