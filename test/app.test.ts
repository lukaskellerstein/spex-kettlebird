import assert from 'node:assert/strict';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import type { DatabaseSync } from 'node:sqlite';
import { after, describe, test } from 'node:test';
import { createApp } from '../src/app.ts';
import { getProduct } from '../src/catalog.ts';
import { shipping } from '../src/config.ts';
import { formatPrice } from '../src/money.ts';
import { findOrder } from '../src/orders.ts';
import { SHORT_OF_STOCK } from '../src/page.ts';
import { item, memoryStore } from './helpers.ts';

const servers: http.Server[] = [];
after(() => servers.forEach((server) => server.close()));

async function start(db: DatabaseSync, log: (message: string) => void = () => {}): Promise<string> {
  const server = http.createServer(createApp(db, { log }));
  servers.push(server);
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  return `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
}

describe('GET /', () => {
  test('shows every item with its price and stock', async () => {
    const base = await start(
      memoryStore([
        item({ name: 'Sencha', stock: 5, priceCents: 18900 }),
        item({ name: 'Dragon Well', stock: 0, priceCents: 29000 }),
        item({ kind: 'teaware', name: 'Cup', priceCents: 22000, photo: 'cup.svg' }),
      ]),
    );
    const res = await fetch(base + '/');
    assert.equal(res.status, 200);
    assert.equal(res.headers.get('content-type'), 'text/html; charset=utf-8');
    assert.match(res.headers.get('content-security-policy') ?? '', /default-src 'none'/);
    assert.equal(res.headers.get('x-content-type-options'), 'nosniff');

    const page = await res.text();
    const prices = [18900, 29000, 22000].map(formatPrice);
    for (const text of ['Sencha', 'Dragon Well', 'Cup', ...prices, 'Green tea', 'Teapots and cups']) {
      assert.ok(page.includes(text), `page has no "${text}"`);
    }
    assert.ok(!page.includes('Black tea'), 'an empty group is shown');
    assert.equal(page.match(/>Out of stock</g)?.length, 1);
    assert.equal(page.match(/>In stock</g)?.length, 2);
    assert.ok(page.includes('src="/photos/cup.svg"'));
  });

  test('escapes text from the database', async () => {
    const base = await start(memoryStore([item({ name: '<img src=x onerror=alert(1)>' })]));
    const page = await (await fetch(base + '/')).text();
    assert.ok(!page.includes('<img src=x'));
    assert.ok(page.includes('&lt;img src=x onerror=alert(1)&gt;'));
  });

  test('says so when the store is empty', async () => {
    const base = await start(memoryStore());
    assert.match(await (await fetch(base + '/')).text(), /nothing in the store yet/);
  });

  test('HEAD gives the headers and no body', async () => {
    const base = await start(memoryStore([item()]));
    const res = await fetch(base + '/', { method: 'HEAD' });
    assert.equal(res.status, 200);
    assert.equal(await res.text(), '');
  });
});

describe('other requests', () => {
  test('serves photos and the stylesheet', async () => {
    const base = await start(memoryStore());
    const photo = await fetch(base + '/photos/sencha.svg');
    assert.equal(photo.status, 200);
    assert.equal(photo.headers.get('content-type'), 'image/svg+xml');
    assert.match(await photo.text(), /^<svg /);
    const css = await fetch(base + '/styles.css');
    assert.equal(css.headers.get('content-type'), 'text/css; charset=utf-8');
  });

  test('gives 404 for unknown paths and for files outside public/', async () => {
    const base = await start(memoryStore());
    for (const urlPath of ['/nope', '/photos/nope.svg', '/%2e%2e/package.json', '/%2e%2e/src/server.ts']) {
      const res = await fetch(base + urlPath);
      assert.equal(res.status, 404, urlPath);
      assert.match(await res.text(), /Page not found/);
    }
  });

  test('gives 405 for anything but GET and HEAD', async () => {
    const base = await start(memoryStore());
    const res = await fetch(base + '/', { method: 'POST' });
    assert.equal(res.status, 405);
    assert.equal(res.headers.get('allow'), 'GET, HEAD');
  });

  test('gives 500 and logs it when the database fails', async () => {
    const db = memoryStore();
    const logs: string[] = [];
    const base = await start(db, (message) => logs.push(message));
    db.close();
    const res = await fetch(base + '/');
    assert.equal(res.status, 500);
    assert.equal(logs.length, 1);
    assert.match(logs[0] ?? '', /^GET \/ failed/);
  });
});

describe('the basket', () => {
  // Ids follow the order of the items: Sencha is 1, Cup is 2, Dragon Well is 3.
  const shop = () =>
    memoryStore([
      item({ name: 'Sencha', priceCents: 18900, stock: 5 }),
      item({ kind: 'teaware', name: 'Cup', priceCents: 22000, stock: 3, photo: 'cup.svg' }),
      item({ name: 'Dragon Well', priceCents: 29000, stock: 0 }),
    ]);

  function post(base: string, path: string, fields: Record<string, string>, headers: Record<string, string> = {}) {
    return fetch(base + path, { method: 'POST', body: new URLSearchParams(fields), headers, redirect: 'manual' });
  }

  const cookieOf = (res: Response): string => res.headers.get('set-cookie') ?? '';

  test('"Add to basket" puts one in, one more each time, and goes back to the card', async () => {
    const base = await start(shop());
    const first = await post(base, '/basket/add', { product: '1' });
    assert.equal(first.status, 303);
    assert.equal(first.headers.get('location'), '/#product-1');
    assert.match(cookieOf(first), /^basket=1:1; Path=\/; Max-Age=7200; HttpOnly; SameSite=Lax$/);

    const second = await post(base, '/basket/add', { product: '1' }, { cookie: 'basket=1:1' });
    assert.match(cookieOf(second), /^basket=1:2;/);
    const cup = await post(base, '/basket/add', { product: '2' }, { cookie: 'basket=1:2' });
    assert.match(cookieOf(cup), /^basket=1:2\|2:1;/);
  });

  test('an item that is out of stock does not go in, and its card has no button', async () => {
    const base = await start(shop());
    const res = await post(base, '/basket/add', { product: '3' });
    assert.match(cookieOf(res), /^basket=; Path=\/; Max-Age=0;/);

    const page = await (await fetch(base + '/')).text();
    assert.equal(page.match(/action="\/basket\/add"/g)?.length, 2);
    assert.ok(!page.includes('aria-label="Add to basket: Dragon Well"'));
  });

  test('the store page shows the count, and the amount on each card', async () => {
    const base = await start(shop());
    assert.match(await (await fetch(base + '/')).text(), />Basket<\/a>/);

    const page = await (await fetch(base + '/', { headers: { cookie: 'basket=1:2|2:3' } })).text();
    assert.match(page, />Basket \(5\)<\/a>/);
    assert.match(page, />2 in your basket</);
    assert.match(page, />3 in your basket</);
    assert.match(page, /That is all we have/);
    assert.equal(page.match(/action="\/basket\/add"/g)?.length, 1, 'only Sencha has a button: all 3 cups are in the basket');
  });

  test('the basket page lists the items, their prices and the total', async () => {
    const base = await start(shop());
    const res = await fetch(base + '/basket', { headers: { cookie: 'basket=1:2|2:1' } });
    assert.equal(res.status, 200);
    assert.equal(res.headers.get('cache-control'), 'no-store');
    const page = await res.text();
    for (const text of ['Sencha', 'Cup', formatPrice(37800), formatPrice(22000), formatPrice(59800)]) {
      assert.ok(page.includes(text), `page has no "${text}"`);
    }
    assert.match(page, /Shipping is not in this total/);
    assert.match(page, /name="quantity" value="2" min="1" max="5"/);
  });

  test('the basket page says so when the basket is empty, or the cookie is junk', async () => {
    const base = await start(shop());
    for (const cookie of ['', 'basket=', 'basket=<script>', 'basket=99:1']) {
      const page = await (await fetch(base + '/basket', { headers: { cookie } })).text();
      assert.match(page, /Your basket is empty/, cookie);
    }
  });

  test('the basket page marks an item that went out of stock, and leaves it out of the total', async () => {
    const base = await start(shop());
    const page = await (await fetch(base + '/basket', { headers: { cookie: 'basket=3:1|2:9' } })).text();
    assert.match(page, /Dragon Well/);
    assert.match(page, /Out of stock now\. The total does not count it\./);
    assert.match(page, /We have only 3, so the total counts 3\./);
    assert.ok(page.includes(`Total <strong>${formatPrice(66000)}</strong>`));
  });

  test('"Update" changes the amount, up to the stock', async () => {
    const base = await start(shop());
    const res = await post(base, '/basket/set', { product: '1', quantity: '4' }, { cookie: 'basket=1:2|2:1' });
    assert.equal(res.status, 303);
    assert.equal(res.headers.get('location'), '/basket');
    assert.match(cookieOf(res), /^basket=1:4\|2:1;/);

    const capped = await post(base, '/basket/set', { product: '2', quantity: '50' }, { cookie: 'basket=2:1' });
    assert.match(cookieOf(capped), /^basket=2:3;/);
  });

  test('"Remove" takes an item out, and the last one deletes the cookie', async () => {
    const base = await start(shop());
    const one = await post(base, '/basket/remove', { product: '2' }, { cookie: 'basket=1:4|2:1' });
    assert.equal(one.headers.get('location'), '/basket');
    assert.match(cookieOf(one), /^basket=1:4;/);

    const last = await post(base, '/basket/remove', { product: '1' }, { cookie: 'basket=1:4' });
    assert.match(cookieOf(last), /^basket=; Path=\/; Max-Age=0;/);
  });

  test('escapes item names on the basket page', async () => {
    const base = await start(memoryStore([item({ name: '<img src=x onerror=alert(1)>' })]));
    const page = await (await fetch(base + '/basket', { headers: { cookie: 'basket=1:1' } })).text();
    assert.ok(!page.includes('<img src=x'));
    assert.ok(page.includes('&lt;img src=x onerror=alert(1)&gt;'));
  });

  test('refuses a form from another web site', async () => {
    const base = await start(shop());
    const foreign: Record<string, string>[] = [{ 'sec-fetch-site': 'cross-site' },{ 'sec-fetch-site': 'same-site' }, { origin: 'https://evil.example' }];
    for (const headers of foreign) {
      const res = await post(base, '/basket/add', { product: '1' }, headers);
      assert.equal(res.status, 403, JSON.stringify(headers));
      assert.equal(res.headers.get('set-cookie'), null);
    }
    const own = await post(base, '/basket/add', { product: '1' }, { 'sec-fetch-site': 'same-origin', origin: base });
    assert.equal(own.status, 303);
  });

  test('refuses bad forms and says so', async () => {
    const base = await start(shop());
    const cases: [string, Record<string, string>, number][] = [
      ['/basket/add', { product: 'abc' }, 400],
      ['/basket/add', {}, 400],
      ['/basket/add', { product: '99' }, 404],
      ['/basket/set', { product: '1', quantity: '-1' }, 400],
      ['/basket/set', { product: '1', quantity: '2.5' }, 400],
      ['/basket/set', { product: '1' }, 400],
      ['/basket/add', { product: '1', note: 'x'.repeat(3000) }, 413],
    ];
    for (const [path, fields, status] of cases) {
      const res = await post(base, path, fields, { cookie: 'basket=1:1' });
      assert.equal(res.status, status, `${path} ${JSON.stringify(fields).slice(0, 60)}`);
      assert.equal(res.headers.get('set-cookie'), null);
      assert.match(await res.text(), /That did not work/);
    }

    const plain = await fetch(base + '/basket/add', {
      method: 'POST',
      body: 'product=1',
      headers: { 'content-type': 'text/plain' },
    });
    assert.equal(plain.status, 415);
  });

  test('the basket forms take POST only', async () => {
    const base = await start(shop());
    for (const path of ['/basket/add', '/basket/set', '/basket/remove']) {
      const res = await fetch(base + path);
      assert.equal(res.status, 405, path);
      assert.equal(res.headers.get('allow'), 'POST');
    }
  });
});

describe('the checkout', () => {
  // Ids follow the order of the items: Sencha is 1, Cup is 2, Dragon Well is 3.
  const shop = () =>
    memoryStore([
      item({ name: 'Sencha', priceCents: 18900, stock: 5 }),
      item({ kind: 'teaware', name: 'Cup', priceCents: 22000, stock: 3, photo: 'cup.svg' }),
      item({ name: 'Dragon Well', priceCents: 29000, stock: 0 }),
    ]);

  const customer = {
    name: 'Jana Nováková',
    email: 'jana@example.cz',
    street: 'Korunní 12',
    city: 'Praha',
    postalCode: '120 00',
  };

  // 2 Sencha and 1 Cup, with shipping.
  const BASKET = 'basket=1:2|2:1';
  const TOTAL = 2 * 18900 + 22000 + shipping.flatCents;

  function postCheckout(base: string, fields: Record<string, string>, headers: Record<string, string> = {}) {
    return fetch(base + '/checkout', {
      method: 'POST',
      body: new URLSearchParams(fields),
      headers: { cookie: BASKET, ...headers },
      redirect: 'manual',
    });
  }

  const ordersIn = (db: DatabaseSync) => (db.prepare('SELECT count(*) AS n FROM orders').get() as { n: number }).n;

  test('the basket page has a Check out button, and says what shipping costs', async () => {
    const base = await start(shop());
    const page = await (await fetch(base + '/basket', { headers: { cookie: BASKET } })).text();
    assert.match(page, /<a class="button" href="\/checkout">Check out<\/a>/);
    assert.ok(page.includes(`It is ${formatPrice(shipping.flatCents)} for the whole order.`));
    assert.ok(!page.includes(SHORT_OF_STOCK));
  });

  test('a basket that is short of stock has no Check out button, and says what to fix', async () => {
    const base = await start(shop());
    for (const cookie of ['basket=1:1|3:1', 'basket=2:9']) {
      const page = await (await fetch(base + '/basket', { headers: { cookie } })).text();
      assert.ok(page.includes(SHORT_OF_STOCK), cookie);
      assert.ok(!page.includes('href="/checkout"'), cookie);
    }
  });

  test('the checkout shows the items, the shipping, the total and the form', async () => {
    const base = await start(shop());
    const res = await fetch(base + '/checkout', { headers: { cookie: BASKET } });
    assert.equal(res.status, 200);
    assert.equal(res.headers.get('cache-control'), 'no-store');
    const page = await res.text();
    for (const text of [
      '2 × Sencha',
      '1 × Cup',
      formatPrice(2 * 18900 + 22000),
      formatPrice(shipping.flatCents),
      formatPrice(TOTAL),
      'We ship only inside Czechia.',
      `<input type="hidden" name="total" value="${TOTAL}">`,
      'autocomplete="postal-code"',
      'type="email"',
    ]) {
      assert.ok(page.includes(text), `page has no "${text}"`);
    }
    for (const field of Object.keys(customer)) assert.ok(page.includes(`name="${field}"`), field);
  });

  test('an empty basket, or one short of stock, goes back to the basket', async () => {
    const base = await start(shop());
    for (const cookie of ['', 'basket=99:1', 'basket=1:1|3:1', 'basket=2:9']) {
      const res = await fetch(base + '/checkout', { headers: { cookie }, redirect: 'manual' });
      assert.equal(res.status, 303, cookie);
      assert.equal(res.headers.get('location'), '/basket');
    }
  });

  test('placing an order saves it, takes the stock, empties the basket, and shows the order', async () => {
    const db = shop();
    const base = await start(db);
    const res = await postCheckout(base, { ...customer, postalCode: '12000', total: String(TOTAL) });
    assert.equal(res.status, 303);
    assert.match(res.headers.get('set-cookie') ?? '', /^basket=; Path=\/; Max-Age=0;/);
    const location = res.headers.get('location') ?? '';
    assert.match(location, /^\/order\/[A-Za-z0-9_-]{22}$/);

    const order = findOrder(db, location.slice('/order/'.length));
    assert.equal(order?.totalCents, TOTAL);
    assert.deepEqual(order?.customer, customer);
    assert.equal(getProduct(db, 1)?.stock, 3);
    assert.equal(getProduct(db, 2)?.stock, 2);

    const shown = await fetch(base + location);
    assert.equal(shown.status, 200);
    assert.equal(shown.headers.get('cache-control'), 'no-store');
    const page = await shown.text();
    for (const text of [
      'Thank you for your order',
      'Order number <strong>1</strong>',
      '2 × Sencha',
      formatPrice(TOTAL),
      'Jana Nováková<br>Korunní 12<br>120 00 Praha<br>Czechia',
      'jana@example.cz',
      '<meta name="robots" content="noindex">',
    ]) {
      assert.ok(page.includes(text), `page has no "${text}"`);
    }
  });

  test('a form with mistakes comes back with messages, and keeps what the visitor typed', async () => {
    const db = shop();
    const base = await start(db);
    const res = await postCheckout(base, {
      ...customer,
      name: '<b>Jana</b>',
      email: 'jana@',
      postalCode: '811 01',
      city: '',
      total: String(TOTAL),
    });
    assert.equal(res.status, 422);
    assert.equal(res.headers.get('set-cookie'), null);
    const page = await res.text();
    assert.match(page, /Please check the marked fields\./);
    assert.match(page, /does not look like an email address/);
    assert.match(page, /We ship only inside Czechia\. A Czech postal code has 5 digits/);
    assert.match(page, /Please give the town or city\./);
    assert.match(page, /id="field-email"[^>]*aria-describedby="field-email-error"[^>]*aria-invalid="true"/);
    assert.ok(page.includes('value="&lt;b&gt;Jana&lt;/b&gt;"'));
    assert.ok(page.includes('value="811 01"'));
    assert.equal(ordersIn(db), 0);
  });

  test('a total that changed since the visitor saw it comes back with the new total', async () => {
    const db = shop();
    const base = await start(db);
    db.prepare('UPDATE products SET price_cents = 19900 WHERE id = 1').run();
    const res = await postCheckout(base, { ...customer, total: String(TOTAL) });
    assert.equal(res.status, 409);
    const page = await res.text();
    assert.match(page, /Your basket or our prices changed/);
    assert.ok(page.includes(`value="${TOTAL + 2 * 1000}"`));
    assert.ok(page.includes('value="Jana Nováková"'));
    assert.equal(ordersIn(db), 0);
  });

  test('a basket that went short of stock goes back to the basket, and nothing is saved', async () => {
    const db = shop();
    const base = await start(db);
    db.prepare('UPDATE products SET stock = 1 WHERE id = 1').run();
    const res = await postCheckout(base, { ...customer, total: String(TOTAL) });
    assert.equal(res.status, 303);
    assert.equal(res.headers.get('location'), '/basket');
    assert.equal(res.headers.get('set-cookie'), null);
    assert.equal(ordersIn(db), 0);

    const empty = await postCheckout(base, { ...customer, total: String(TOTAL) }, { cookie: '' });
    assert.equal(empty.headers.get('location'), '/basket');
  });

  test('refuses a checkout form from another web site', async () => {
    const db = shop();
    const base = await start(db);
    const foreign: Record<string, string>[] = [{ 'sec-fetch-site': 'cross-site' }, { origin: 'https://evil.example' }];
    for (const headers of foreign) {
      const res = await postCheckout(base, { ...customer, total: String(TOTAL) }, headers);
      assert.equal(res.status, 403, JSON.stringify(headers));
      assert.equal(res.headers.get('set-cookie'), null);
    }
    assert.equal(ordersIn(db), 0);
  });

  test('refuses a broken checkout form', async () => {
    const base = await start(shop());
    for (const [fields, status] of [
      [{ ...customer }, 400],
      [{ ...customer, total: 'abc' }, 400],
      [{ ...customer, total: String(TOTAL), street: 'x'.repeat(9000) }, 413],
    ] as const) {
      const res = await postCheckout(base, fields);
      assert.equal(res.status, status);
      assert.match(await res.text(), /That did not work/);
    }
  });

  test('an order page that does not exist is not found', async () => {
    const base = await start(shop());
    for (const path of ['/order/' + 'A'.repeat(22), '/order/1', '/order/']) {
      const res = await fetch(base + path);
      assert.equal(res.status, 404, path);
    }
  });

  test('escapes what the visitor typed on the order page', async () => {
    const db = shop();
    const base = await start(db);
    const res = await postCheckout(base, { ...customer, name: '<img src=x onerror=alert(1)>', total: String(TOTAL) });
    const page = await (await fetch(base + (res.headers.get('location') ?? ''))).text();
    assert.ok(!page.includes('<img src=x'));
    assert.ok(page.includes('&lt;img src=x onerror=alert(1)&gt;'));
  });

  test('the checkout takes GET, HEAD and POST only', async () => {
    const base = await start(shop());
    const res = await fetch(base + '/checkout', { method: 'PUT' });
    assert.equal(res.status, 405);
    assert.equal(res.headers.get('allow'), 'GET, HEAD, POST');
  });
});
