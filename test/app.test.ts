import assert from 'node:assert/strict';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import type { DatabaseSync } from 'node:sqlite';
import { after, describe, test } from 'node:test';
import { createApp } from '../src/app.ts';
import { formatPrice } from '../src/money.ts';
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
