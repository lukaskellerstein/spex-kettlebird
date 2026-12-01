// Spec basket, over HTTP with a real server: Add to basket from the catalog;
// Out of stock products stay out of the basket (the product sells out after the
// page loaded); Basket amount on the catalog (add at the stock); Change the
// amount; Take a product out; Amount not above the stock; Basket follows the
// current stock; Product no longer for sale; Basket shows the current price;
// Basket stays in the browser for 2 hours (the cookie, no baskets in the data
// file); No cookie without a basket; Basket changes come only from the store
// pages; Bad basket request. Design D2, D4, D5, D7.
//
// The stock and price changes run here, not in the e2e tests, because the e2e
// tests share one data file.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import type { DatabaseSync } from 'node:sqlite';
import { startTestServer, type TestServer } from '../helpers.ts';

const NBSP = ' ';
const FORM = 'application/x-www-form-urlencoded';

type Answer = { status: number; headers: http.IncomingHttpHeaders; body: string };

/** A request with exactly the given headers: no Origin or Cookie unless asked. */
function request(server: TestServer, method: string, path: string, headers: Record<string, string> = {}, body?: string): Promise<Answer> {
  return new Promise((resolve, reject) => {
    const req = http.request({ host: '127.0.0.1', port: server.port, method, path, headers }, (res) => {
      let text = '';
      res.setEncoding('utf8');
      res.on('data', (chunk: string) => (text += chunk));
      res.on('end', () => resolve({ status: res.statusCode ?? 0, headers: res.headers, body: text }));
    });
    req.on('error', reject);
    req.end(body);
  });
}

type PostOptions = { cookie?: string; origin?: string | null; contentType?: string; body?: string };

/** A form POST as the store's own page sends it, unless the options say otherwise. */
function post(server: TestServer, path: string, fields: Record<string, string>, options: PostOptions = {}): Promise<Answer> {
  const body = options.body ?? new URLSearchParams(fields).toString();
  const headers: Record<string, string> = {
    'Content-Type': options.contentType ?? FORM,
    'Content-Length': String(Buffer.byteLength(body)),
  };
  if (options.origin !== null) headers.Origin = options.origin ?? server.base;
  if (options.cookie !== undefined) headers.Cookie = `basket=${options.cookie}`;
  return request(server, 'POST', path, headers, body);
}

function get(server: TestServer, path: string, cookie?: string): Promise<Answer> {
  return request(server, 'GET', path, cookie === undefined ? {} : { Cookie: `basket=${cookie}` });
}

/** The one Set-Cookie header, or undefined. */
function setCookie(answer: Answer): string | undefined {
  const all = answer.headers['set-cookie'] ?? [];
  assert.ok(all.length <= 1, `more than one cookie: ${all.join(' | ')}`);
  return all[0];
}

/** The basket value the answer gives the browser. */
function basketValue(answer: Answer): string | undefined {
  const cookie = setCookie(answer);
  if (cookie === undefined) return undefined;
  const match = /^basket=([^;]*);/.exec(cookie);
  assert.ok(match, `not the basket cookie: ${cookie}`);
  return match[1];
}

function idOf(db: DatabaseSync, name: string): number {
  return (db.prepare('SELECT id FROM products WHERE name = ?').get(name) as { id: number }).id;
}

/** The HTML of one basket line, found by its name. */
function basketLine(page: string, name: string): string {
  const found = page.split('<article').slice(1).find((c) => c.includes(`>${name}</h2>`));
  assert.ok(found, `no line for ${name}`);
  return found;
}

function lineNames(page: string): string[] {
  return [...page.matchAll(/<h2 id="line-\d+" class="line-name">([^<]*)<\/h2>/g)].map((m) => m[1]!);
}

// --- No cookie without a basket ---

test('GET / and GET /basket with no cookie set no cookie, and are not stored', async (t) => {
  const server = await startTestServer(t);
  for (const path of ['/', '/basket']) {
    const res = await get(server, path);
    assert.equal(res.status, 200, path);
    assert.equal(setCookie(res), undefined, path);
    assert.equal(res.headers['cache-control'], 'no-store', path);
    // With `no-referrer`, a browser sends `Origin: null` on the basket forms.
    assert.equal(res.headers['referrer-policy'], 'same-origin', path);
  }
  assert.match((await get(server, '/basket')).body, /Your basket is empty\./);
});

test('HEAD /basket has the headers and no body', async (t) => {
  const server = await startTestServer(t);
  const res = await request(server, 'HEAD', '/basket');
  assert.equal(res.status, 200);
  assert.equal(res.body, '');
});

// --- Add to basket from the catalog ---

test('add "sencha" gives a 303 back to its card, and a 2-hour cookie', async (t) => {
  const server = await startTestServer(t);
  const sencha = idOf(server.db, 'sencha');
  const res = await post(server, '/basket/add', { product: String(sencha) });
  assert.equal(res.status, 303);
  assert.equal(res.headers.location, `/#product-${sencha}`);
  assert.equal(setCookie(res), `basket=${sencha}:1; Path=/; Max-Age=7200; HttpOnly; SameSite=Lax`);

  const again = await post(server, '/basket/add', { product: String(sencha) }, { cookie: `${sencha}:1` });
  assert.equal(basketValue(again), `${sencha}:2`);

  const catalog = await get(server, '/', `${sencha}:2`);
  assert.match(catalog.body, />Basket \(2\)<\/a>/);
  assert.ok(catalog.body.includes('In your basket: 2'));
  assert.equal(setCookie(catalog), undefined);
});

test('add a teapot works like a tea', async (t) => {
  const server = await startTestServer(t);
  const teapot = idOf(server.db, 'Clay teapot');
  assert.equal(basketValue(await post(server, '/basket/add', { product: String(teapot) })), `${teapot}:1`);
});

test('add "Gyokuro" (stock 0) changes nothing and goes back to its card', async (t) => {
  const server = await startTestServer(t);
  const gyokuro = idOf(server.db, 'Gyokuro');
  const res = await post(server, '/basket/add', { product: String(gyokuro) });
  assert.equal(res.status, 303);
  assert.equal(res.headers.location, `/#product-${gyokuro}`);
  assert.equal(setCookie(res), undefined);
});

test('the product sells out after the page loaded: the add changes nothing', async (t) => {
  const server = await startTestServer(t);
  const sencha = idOf(server.db, 'sencha');
  const assam = idOf(server.db, 'Assam');
  server.db.prepare('UPDATE products SET stock = 0 WHERE id = ?').run(sencha);
  const res = await post(server, '/basket/add', { product: String(sencha) }, { cookie: `${assam}:1` });
  assert.equal(res.status, 303);
  assert.equal(setCookie(res), undefined);
  assert.match((await get(server, '/')).body, new RegExp(`id="product-${sencha}"[^]*?Out of stock`));
});

test('add when the basket holds all the stock changes nothing', async (t) => {
  const server = await startTestServer(t);
  const teapot = idOf(server.db, 'Clay teapot');
  const res = await post(server, '/basket/add', { product: String(teapot) }, { cookie: `${teapot}:2` });
  assert.equal(res.status, 303);
  assert.equal(setCookie(res), undefined);
  assert.ok((await get(server, '/', `${teapot}:2`)).body.includes('That is all we have.'));
});

// --- Change the amount, take a product out ---

test('update sets the amount, and the basket page shows the new line price', async (t) => {
  const server = await startTestServer(t);
  const sencha = idOf(server.db, 'sencha');
  const res = await post(server, '/basket/update', { product: String(sencha), amount: '3' }, { cookie: `${sencha}:1` });
  assert.equal(res.status, 303);
  assert.equal(res.headers.location, '/basket');
  assert.equal(basketValue(res), `${sencha}:3`);
  const page = (await get(server, '/basket', `${sencha}:3`)).body;
  assert.ok(basketLine(page, 'sencha').includes(`<p class="line-price">567${NBSP}Kč</p>`));
});

test('update above the stock: the basket page lowers it to the stock and says so, once', async (t) => {
  const server = await startTestServer(t);
  const sencha = idOf(server.db, 'sencha');
  const res = await post(server, '/basket/update', { product: String(sencha), amount: '9' }, { cookie: `${sencha}:1` });
  assert.equal(basketValue(res), `${sencha}:9`);

  const page = await get(server, '/basket', `${sencha}:9`);
  assert.match(basketLine(page.body, 'sencha'), /name="amount" value="5"/);
  assert.ok(page.body.includes('We have only 5 of sencha.'));
  assert.equal(basketValue(page), `${sencha}:5`);

  const next = await get(server, '/basket', `${sencha}:5`);
  assert.ok(!next.body.includes('We have only'));
  assert.equal(setCookie(next), undefined);
});

test('update to 0 takes the line out', async (t) => {
  const server = await startTestServer(t);
  const sencha = idOf(server.db, 'sencha');
  const assam = idOf(server.db, 'Assam');
  const res = await post(server, '/basket/update', { product: String(sencha), amount: '0' }, { cookie: `${sencha}:1.${assam}:1` });
  assert.equal(basketValue(res), `${assam}:1`);
  assert.deepEqual(lineNames((await get(server, '/basket', `${assam}:1`)).body), ['Assam']);
});

test('remove takes one line out, and the last one deletes the cookie', async (t) => {
  const server = await startTestServer(t);
  const sencha = idOf(server.db, 'sencha');
  const assam = idOf(server.db, 'Assam');
  const first = await post(server, '/basket/remove', { product: String(sencha) }, { cookie: `${sencha}:2.${assam}:1` });
  assert.equal(first.status, 303);
  assert.equal(first.headers.location, '/basket');
  assert.equal(basketValue(first), `${assam}:1`);

  const last = await post(server, '/basket/remove', { product: String(assam) }, { cookie: `${assam}:1` });
  assert.equal(setCookie(last), 'basket=; Path=/; Max-Age=0; HttpOnly; SameSite=Lax');
});

// --- The basket follows the store data ---

test('a stock below the amount lowers it, with a message that shows once', async (t) => {
  const server = await startTestServer(t);
  const sencha = idOf(server.db, 'sencha');
  server.db.prepare('UPDATE products SET stock = 3 WHERE id = ?').run(sencha);
  const page = await get(server, '/basket', `${sencha}:4`);
  assert.match(basketLine(page.body, 'sencha'), /name="amount" value="3"/);
  assert.ok(page.body.includes('We have only 3 of sencha.'));
  assert.equal(basketValue(page), `${sencha}:3`);

  const again = await get(server, '/basket', `${sencha}:3`);
  assert.ok(!again.body.includes('We have only'));
  assert.equal(setCookie(again), undefined);
});

test('a product that sold out is taken out, with a message', async (t) => {
  const server = await startTestServer(t);
  const sencha = idOf(server.db, 'sencha');
  const assam = idOf(server.db, 'Assam');
  server.db.prepare('UPDATE products SET stock = 0 WHERE id = ?').run(sencha);
  const page = await get(server, '/basket', `${sencha}:1.${assam}:1`);
  assert.deepEqual(lineNames(page.body), ['Assam']);
  assert.ok(page.body.includes('sencha is out of stock now. We took it out of your basket.'));
  assert.equal(basketValue(page), `${assam}:1`);
});

test('a product removed from the store data is taken out, with a message', async (t) => {
  const server = await startTestServer(t);
  const sencha = idOf(server.db, 'sencha');
  const assam = idOf(server.db, 'Assam');
  server.db.prepare('DELETE FROM products WHERE id = ?').run(sencha);
  const page = await get(server, '/basket', `${sencha}:1.${assam}:1`);
  assert.deepEqual(lineNames(page.body), ['Assam']);
  assert.ok(page.body.includes('A product in your basket is no longer for sale. We took it out.'));
});

test('the basket shows the price a product has now', async (t) => {
  const server = await startTestServer(t);
  const sencha = idOf(server.db, 'sencha');
  server.db.prepare('UPDATE products SET price_minor = 19900 WHERE id = ?').run(sencha);
  const page = (await get(server, '/basket', `${sencha}:2`)).body;
  const line = basketLine(page, 'sencha');
  assert.ok(line.includes(`<span class="price">199${NBSP}Kč</span> each`));
  assert.ok(line.includes(`<p class="line-price">398${NBSP}Kč</p>`));
  assert.ok(page.includes(`<strong class="total-price">398${NBSP}Kč</strong>`));
});

test('a broken cookie shows an empty basket and deletes the cookie; the catalog leaves it alone', async (t) => {
  const server = await startTestServer(t);
  const page = await get(server, '/basket', 'not:a.basket');
  assert.ok(page.body.includes('Your basket is empty.'));
  assert.equal(setCookie(page), 'basket=; Path=/; Max-Age=0; HttpOnly; SameSite=Lax');
  assert.equal(setCookie(await get(server, '/', 'not:a.basket')), undefined);
});

// --- Only the store's own pages, and bad requests ---

test('a basket change from another site gets 403 and changes nothing', async (t) => {
  const server = await startTestServer(t);
  const sencha = idOf(server.db, 'sencha');
  const assam = idOf(server.db, 'Assam');
  const res = await post(server, '/basket/add', { product: String(assam) }, { cookie: `${sencha}:1`, origin: 'http://evil.example' });
  assert.equal(res.status, 403);
  assert.equal(setCookie(res), undefined);
  assert.match(res.body, /The basket can change only from the pages of this store\./);
});

test('a basket change with no Origin, or Origin null, gets 403', async (t) => {
  const server = await startTestServer(t);
  const sencha = String(idOf(server.db, 'sencha'));
  for (const origin of [null, 'null']) {
    const res = await post(server, '/basket/add', { product: sencha }, { origin });
    assert.equal(res.status, 403, String(origin));
    assert.equal(setCookie(res), undefined, String(origin));
  }
});

test('an amount that is not a whole number gets 400 with a link to the basket', async (t) => {
  const server = await startTestServer(t);
  const sencha = idOf(server.db, 'sencha');
  for (const amount of ['two', '-1', '1.5', '']) {
    const res = await post(server, '/basket/update', { product: String(sencha), amount }, { cookie: `${sencha}:1` });
    assert.equal(res.status, 400, amount);
    assert.match(res.body, /<a href="\/basket">/, amount);
    assert.equal(setCookie(res), undefined, amount);
  }
});

test('a product that does not exist, or no product, gets 400', async (t) => {
  const server = await startTestServer(t);
  const cases: Record<string, string>[] = [{ product: '99999' }, {}, { product: 'abc' }, { product: '1'.repeat(16) }];
  for (const fields of cases) {
    const res = await post(server, '/basket/add', fields);
    assert.equal(res.status, 400, JSON.stringify(fields));
    assert.equal(setCookie(res), undefined);
  }
});

test('another method on a basket change address gets 405 with Allow: POST', async (t) => {
  const server = await startTestServer(t);
  for (const [method, path] of [['GET', '/basket/add'], ['HEAD', '/basket/update'], ['PUT', '/basket/remove']] as const) {
    const res = await request(server, method, path);
    assert.equal(res.status, 405, `${method} ${path}`);
    assert.equal(res.headers.allow, 'POST', `${method} ${path}`);
  }
});

test('POST on /basket itself gets 405 with Allow: GET, HEAD', async (t) => {
  const server = await startTestServer(t);
  const res = await post(server, '/basket', { product: '1' });
  assert.equal(res.status, 405);
  assert.equal(res.headers.allow, 'GET, HEAD');
});

test('a form of 2000 bytes gets 413', async (t) => {
  const server = await startTestServer(t);
  const res = await post(server, '/basket/add', {}, { body: `product=1&pad=${'x'.repeat(2000 - 'product=1&pad='.length)}` });
  assert.equal(res.status, 413);
  assert.equal(res.headers.connection, 'close');
  assert.equal(setCookie(res), undefined);
});

test('a body that is not a form gets 400', async (t) => {
  const server = await startTestServer(t);
  const res = await post(server, '/basket/add', {}, { contentType: 'text/plain', body: 'product=1' });
  assert.equal(res.status, 400);
});

// --- No baskets in the data file ---

test('after basket changes, the data file holds no basket and the stock is unchanged', async (t) => {
  const server = await startTestServer(t);
  const tables = () => server.db.prepare(`SELECT name FROM sqlite_master WHERE type = 'table' ORDER BY name`).all().map((r) => r.name);
  const before = tables();
  const sencha = idOf(server.db, 'sencha');
  const stock = () => (server.db.prepare('SELECT stock FROM products WHERE id = ?').get(sencha) as { stock: number }).stock;
  assert.equal(stock(), 5);

  await post(server, '/basket/add', { product: String(sencha) });
  await post(server, '/basket/add', { product: String(sencha) }, { cookie: `${sencha}:1` });
  await post(server, '/basket/update', { product: String(sencha), amount: '4' }, { cookie: `${sencha}:2` });
  await get(server, '/basket', `${sencha}:4`);
  await post(server, '/basket/remove', { product: String(sencha) }, { cookie: `${sencha}:4` });

  assert.deepEqual(tables(), before);
  assert.equal((server.db.prepare('PRAGMA user_version').get() as { user_version: number }).user_version, 1);
  assert.equal(stock(), 5);
});
