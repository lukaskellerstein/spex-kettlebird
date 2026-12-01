import assert from 'node:assert/strict';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { after, before, describe, test } from 'node:test';
import { createApp } from '../../src/app.ts';
import { PATHS } from '../../src/config.ts';
import type { Database } from '../../src/db.ts';
import { isToken, newToken } from '../../src/checkout.ts';
import { productId, setStock, stockOf, testDatabase } from './helpers.ts';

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
  const get = (path: string, init?: RequestInit) => fetch(base + path, init);
  return {
    db,
    get,
    /** Sends a form, as the browser does from a page of the store. */
    post: (path: string, fields: Record<string, string>, headers: Record<string, string> = {}) =>
      get(path, {
        method: 'POST',
        body: new URLSearchParams(fields),
        headers: { 'sec-fetch-site': 'same-origin', ...headers },
        redirect: 'manual',
      }),
  };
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

describe('the basket', () => {
  const app = serve(() => testDatabase());
  const id = (slug: string) => String(productId(app.db, slug));
  const cookieOf = (res: Response) => res.headers.get('set-cookie') ?? '';
  const basket = (value: string) => ({ cookie: `basket=${value}` });

  test('an empty basket says so', async () => {
    const res = await app.get('/basket');
    assert.equal(res.status, 200);
    assert.equal(res.headers.get('cache-control'), 'no-store');
    const body = await res.text();
    assert.match(body, /Your basket is empty/);
    assert.match(body, /<a class="basket-link" href="\/basket" aria-current="page">Basket<\/a>/);
  });

  test('a tea goes in, and the visitor goes back to it', async () => {
    const res = await app.post('/basket/add', { product: id('sencha') });
    assert.equal(res.status, 303);
    assert.equal(res.headers.get('location'), '/#product-sencha');
    assert.equal(
      cookieOf(res),
      // 2 hours: a basket cookie that lives longer needs cookie consent in the EU.
      `basket=${id('sencha')}:1; Path=/; Max-Age=7200; HttpOnly; SameSite=Lax`,
    );
  });

  test('one more of the same tea counts up, and a teapot goes in after it', async () => {
    const more = await app.post('/basket/add', { product: id('sencha') }, basket(`${id('sencha')}:1`));
    assert.match(cookieOf(more), new RegExp(`^basket=${id('sencha')}:2;`));

    const teapot = await app.post(
      '/basket/add',
      { product: id('cast-iron-teapot') },
      basket(`${id('sencha')}:2`),
    );
    assert.match(
      cookieOf(teapot),
      new RegExp(`^basket=${id('sencha')}:2\\|${id('cast-iron-teapot')}:1;`),
    );
  });

  test('a tea that is out of stock does not go in', async () => {
    const res = await app.post('/basket/add', { product: id('gunpowder') });
    assert.equal(res.status, 303);
    assert.equal(res.headers.get('location'), '/#product-gunpowder');
    assert.equal(cookieOf(res), '');
  });

  test('a product that is no longer in the store does not go in', async () => {
    const res = await app.post('/basket/add', { product: '9999' });
    assert.equal(res.status, 303);
    assert.equal(res.headers.get('location'), '/');
    assert.equal(cookieOf(res), '');
  });

  test('the basket page shows each line, its sum, and the total', async () => {
    const res = await app.get('/basket', {
      headers: basket(`${id('sencha')}:2|${id('cast-iron-teapot')}:1`),
    });
    const body = await res.text();
    const sencha = body.slice(body.indexOf('data-line="sencha"'));
    assert.match(sencha, /<a href="\/#product-sencha">Sencha<\/a>/);
    assert.match(sencha, /189\sKč each/);
    assert.match(sencha, /name="quantity" type="number" min="0" max="99" step="1"\s+value="2"/);
    assert.match(sencha, /<p class="basket-sum">378\sKč<\/p>/);
    assert.ok(body.indexOf('data-line="sencha"') < body.indexOf('data-line="cast-iron-teapot"'));
    // 2 × 189 Kč + 1 490 Kč, with no shipping.
    assert.match(
      body,
      /Total, without shipping<\/span>\s*<strong class="price" data-total>1\s868\sKč<\/strong>/,
    );
    assert.match(body, /<span class="basket-count">3<\/span><span class="visually-hidden"> items<\/span>/);
  });

  test('the store page shows what is in the basket, and the add buttons', async () => {
    const body = await (await app.get('/', { headers: basket(`${id('sencha')}:2`) })).text();
    assert.match(body, /<span class="basket-count">2<\/span>/);
    assert.match(card(body, 'sencha'), /In <a href="\/basket">your basket<\/a>: 2/);
    assert.match(card(body, 'sencha'), /action="\/basket\/add"/);
    assert.match(card(body, 'assam'), /Add<span class="visually-hidden"> Assam<\/span> to basket/);
    assert.doesNotMatch(card(body, 'gunpowder'), /<form/);
    assert.doesNotMatch(card(body, 'keemun'), /<form/);
  });

  test('no add button when the basket holds all we have', async () => {
    // The cast iron teapot: 4 in stock.
    const full = basket(`${id('cast-iron-teapot')}:4`);
    const body = await (await app.get('/', { headers: full })).text();
    assert.match(card(body, 'cast-iron-teapot'), /your basket<\/a>: 4/);
    assert.match(card(body, 'cast-iron-teapot'), /That is all we have\./);
    assert.doesNotMatch(card(body, 'cast-iron-teapot'), /<form/);

    const res = await app.post('/basket/add', { product: id('cast-iron-teapot') }, full);
    assert.equal(cookieOf(res), '');
  });

  test('a new amount replaces the old one', async () => {
    const res = await app.post(
      '/basket/update',
      { product: id('sencha'), quantity: '5' },
      basket(`${id('sencha')}:2|${id('assam')}:1`),
    );
    assert.equal(res.status, 303);
    assert.equal(res.headers.get('location'), '/basket');
    assert.match(cookieOf(res), new RegExp(`^basket=${id('sencha')}:5\\|${id('assam')}:1;`));
  });

  test('amount 0 and the remove button both take a line out', async () => {
    const value = basket(`${id('sencha')}:2|${id('assam')}:1`);
    const zero = await app.post('/basket/update', { product: id('sencha'), quantity: '0' }, value);
    assert.match(cookieOf(zero), new RegExp(`^basket=${id('assam')}:1;`));
    const remove = await app.post('/basket/remove', { product: id('assam') }, value);
    assert.match(cookieOf(remove), new RegExp(`^basket=${id('sencha')}:2;`));
  });

  test('taking out the last line deletes the cookie', async () => {
    const res = await app.post('/basket/remove', { product: id('sencha') }, basket(`${id('sencha')}:2`));
    assert.equal(cookieOf(res), 'basket=; Path=/; Max-Age=0; HttpOnly; SameSite=Lax');
  });

  test('an amount change does not put a new product in', async () => {
    const res = await app.post('/basket/update', { product: id('gunpowder'), quantity: '3' });
    assert.equal(res.status, 303);
    assert.equal(cookieOf(res), '');
  });

  test('a change drops products that are no longer in the store', async () => {
    const res = await app.post('/basket/add', { product: id('assam') }, basket('9999:1'));
    assert.match(cookieOf(res), new RegExp(`^basket=${id('assam')}:1;`));
  });

  test('a broken cookie is an empty basket', async () => {
    const body = await (await app.get('/basket', { headers: basket('<script>|x:y') })).text();
    assert.match(body, /Your basket is empty/);
  });

  test('refuses a form from another site, and changes nothing', async () => {
    const res = await app.post(
      '/basket/add',
      { product: id('sencha') },
      { 'sec-fetch-site': 'cross-site' },
    );
    assert.equal(res.status, 403);
    assert.equal(cookieOf(res), '');
    assert.match(await res.text(), /We could not do that/);
  });

  test('refuses a form with no product, or a bad amount', async () => {
    assert.equal((await app.post('/basket/add', {})).status, 400);
    assert.equal((await app.post('/basket/add', { product: 'sencha' })).status, 400);
    assert.equal(
      (await app.post('/basket/update', { product: id('sencha'), quantity: '-1' })).status,
      400,
    );
    assert.equal((await app.post('/basket/update', { product: id('sencha') })).status, 400);
  });

  test('refuses a form that is too big', async () => {
    const res = await app.post('/basket/add', { product: id('sencha'), pad: 'x'.repeat(5000) });
    assert.equal(res.status, 413);
    assert.equal(cookieOf(res), '');
  });

  test('the basket forms take only POST', async () => {
    const res = await app.get('/basket/add');
    assert.equal(res.status, 405);
    assert.equal(res.headers.get('allow'), 'POST');
  });

  test('the basket page takes only GET', async () => {
    const res = await app.post('/basket', {});
    assert.equal(res.status, 405);
    assert.equal(res.headers.get('allow'), 'GET, HEAD');
  });
});

describe('a basket whose stock changed', () => {
  const app = serve(() => {
    const db = testDatabase();
    setStock(db, 'sencha', 0);
    setStock(db, 'assam', 3);
    return db;
  });
  const id = (slug: string) => productId(app.db, slug);

  test('marks a line that is out of stock now, and leaves it out of the total', async () => {
    const cookie = `basket=${id('sencha')}:2|${id('rooibos')}:1`;
    const body = await (await app.get('/basket', { headers: { cookie } })).text();
    const line = body.slice(body.indexOf('data-line="sencha"'), body.indexOf('data-line="rooibos"'));
    assert.match(line, /Out of stock now\. It is not in the total\./);
    assert.doesNotMatch(line, /amount-form/);
    assert.match(line, /Remove<span class="visually-hidden"> Sencha<\/span>/);
    // Only the rooibos: 139 Kč.
    assert.match(body, /data-total>139\sKč</);
  });

  test('counts only what we have, and says so', async () => {
    const cookie = `basket=${id('assam')}:5`;
    const body = await (await app.get('/basket', { headers: { cookie } })).text();
    assert.match(body, /We have only 3\./);
    assert.match(body, /value="3"/);
    // 3 × 169 Kč.
    assert.match(body, /data-total>507\sKč</);
  });

  test('the store page says that a basket tea is out of stock now', async () => {
    const cookie = `basket=${id('sencha')}:2`;
    const body = await (await app.get('/', { headers: { cookie } })).text();
    assert.match(card(body, 'sencha'), /but it is out of stock now/);
    assert.doesNotMatch(card(body, 'sencha'), /<form/);
  });
});

describe('the checkout', () => {
  const app = serve(() => testDatabase());
  const id = (slug: string) => productId(app.db, slug);
  const cookieOf = (res: Response) => res.headers.get('set-cookie') ?? '';
  const basket = (value: string) => ({ cookie: `basket=${value}` });
  const orderCount = () => (app.db.prepare('SELECT count(*) AS n FROM orders').get() as { n: number }).n;
  const address = {
    name: 'Jana Nováková',
    email: 'jana.novakova@example.cz',
    street: 'Lipová 12',
    city: 'Praha 2',
    postalCode: '12000',
  };

  /** Opens the checkout page with this basket, and reads the hidden fields of its form. */
  async function openCheckout(value: string) {
    const res = await app.get('/checkout', { headers: basket(value) });
    assert.equal(res.status, 200);
    const body = await res.text();
    const key = /name="key" value="([^"]+)"/.exec(body)?.[1] ?? '';
    const total = /name="total" value="(\d+)"/.exec(body)?.[1] ?? '';
    return { body, key, total };
  }

  test('the basket page has the way to the checkout, and says what shipping costs', async () => {
    const body = await (await app.get('/basket', { headers: basket(`${id('sencha')}:1`) })).text();
    assert.match(body, /<a class="button" href="\/checkout">Go to checkout<\/a>/);
    assert.match(body, /Shipping inside Czechia: 99\sKč for the whole order\./);
  });

  test('an empty basket goes back to the basket page', async () => {
    const res = await app.get('/checkout', { redirect: 'manual' });
    assert.equal(res.status, 303);
    assert.equal(res.headers.get('location'), '/basket');
  });

  test('shows the lines, the shipping, the total, and the form', async () => {
    const { body, key, total } = await openCheckout(`${id('sencha')}:2|${id('rooibos')}:1`);
    assert.match(body, /<title>Checkout · Kettlebird<\/title>/);
    assert.match(body, /2 ×<\/span> Sencha<\/span>\s*<span>378\sKč<\/span>/);
    // 2 × 189 + 139 = 517 Kč, and 99 Kč shipping.
    assert.match(body, /<dd data-items>517\sKč<\/dd>/);
    assert.match(body, /<dd data-shipping>99\sKč<\/dd>/);
    assert.match(body, /<dd data-total>616\sKč<\/dd>/);
    assert.match(body, /data-checkout-total>616\sKč</);
    assert.equal(total, '61600');
    assert.ok(isToken(key));
    for (const [name, autocomplete] of [
      ['name', 'name'],
      ['email', 'email'],
      ['street', 'address-line1'],
      ['city', 'address-level2'],
      ['postalCode', 'postal-code'],
    ]) {
      assert.match(body, new RegExp(`name="${name}" type="\\w+" value=""\\s+autocomplete="${autocomplete}"`));
    }
    assert.match(body, /Country: <strong>Czechia<\/strong>\. We ship only inside Czechia\./);
    assert.doesNotMatch(body, /name="country"/);
  });

  test('each visit gets a new form key', async () => {
    const value = `${id('sencha')}:1`;
    assert.notEqual((await openCheckout(value)).key, (await openCheckout(value)).key);
  });

  test('places the order, empties the basket, and shows the order page', async () => {
    const value = `${id('dragon-well')}:2|${id('porcelain-cup')}:1`;
    const { key, total } = await openCheckout(value);
    const res = await app.post('/checkout', { ...address, key, total }, basket(value));
    assert.equal(res.status, 303);
    const location = res.headers.get('location') ?? '';
    assert.match(location, /^\/orders\/[\w-]{22}$/);
    assert.equal(cookieOf(res), 'basket=; Path=/; Max-Age=0; HttpOnly; SameSite=Lax');

    const page = await app.get(location);
    assert.equal(page.status, 200);
    assert.equal(page.headers.get('cache-control'), 'no-store');
    const body = await page.text();
    const order = app.db.prepare('SELECT id, total_cents FROM orders WHERE form_key = ?').get(key) as {
      id: number;
      total_cents: number;
    };
    // 2 × 289 + 290 = 868 Kč, and 99 Kč shipping.
    assert.equal(order.total_cents, 96700);
    assert.match(body, /Thank you for your order/);
    assert.match(body, new RegExp(`Your order number is <strong data-order-number>${order.id}</strong>`));
    assert.match(body, /2 ×<\/span> Dragon Well/);
    assert.match(body, /<dd data-total>967\sKč<\/dd>/);
    assert.match(body, /Jana Nováková<br>\s*Lipová 12<br>\s*120 00 Praha 2<br>\s*Czechia/);
    assert.match(body, /Email: jana\.novakova@example\.cz/);
    assert.equal(stockOf(app.db, 'dragon-well'), 12 - 2);
  });

  test('a second click on the button shows the same order, and saves no second one', async () => {
    const value = `${id('milk-oolong')}:1`;
    const { key, total } = await openCheckout(value);
    const before = orderCount();
    const first = await app.post('/checkout', { ...address, key, total }, basket(value));
    const second = await app.post('/checkout', { ...address, key, total }, basket(value));
    assert.equal(second.status, 303);
    assert.equal(second.headers.get('location'), first.headers.get('location'));
    assert.equal(orderCount(), before + 1);
    assert.equal(stockOf(app.db, 'milk-oolong'), 20 - 1);
  });

  test('a wrong field shows the form again, with a message, and saves nothing', async () => {
    const value = `${id('sencha')}:1`;
    const { key, total } = await openCheckout(value);
    const before = orderCount();
    const res = await app.post(
      '/checkout',
      { ...address, name: '<b>Jana</b>', email: 'jana@', postalCode: '811 01', key, total },
      basket(value),
    );
    assert.equal(res.status, 422);
    assert.equal(cookieOf(res), '');
    const body = await res.text();
    assert.match(body, /Please check the fields marked below\./);
    assert.match(body, /This is not an email address\./);
    assert.match(body, /We ship only inside Czechia\. A Czech postal code starts with 1 to 7\./);
    assert.match(body, /id="field-email" name="email" type="email" value="jana@"/);
    assert.match(body, /aria-describedby="field-email-error" aria-invalid="true"/);
    // What the visitor wrote comes back, escaped, and the same form key with it.
    assert.match(body, /value="&lt;b&gt;Jana&lt;\/b&gt;"/);
    assert.match(body, new RegExp(`name="key" value="${key}"`));
    assert.equal(orderCount(), before);
  });

  test('a line above the stock of now sends the visitor back to the basket, with a message', async () => {
    setStock(app.db, 'chamomile', 1);
    const value = `${id('chamomile')}:2`;
    const res = await app.get('/checkout', { headers: basket(value), redirect: 'manual' });
    assert.equal(res.status, 303);
    assert.equal(res.headers.get('location'), '/basket?refused=stock');

    const body = await (await app.get('/basket?refused=stock', { headers: basket(value) })).text();
    assert.match(body, /We cannot take the order yet\./);
    assert.match(body, /We have only 1\./);
    assert.match(body, /To check out, remove what is out of stock/);
    assert.doesNotMatch(body, /href="\/checkout"/);
  });

  test('the stock changes while the visitor writes the address: back to the basket', async () => {
    const value = `${id('tie-guan-yin')}:2`;
    const { key, total } = await openCheckout(value);
    setStock(app.db, 'tie-guan-yin', 0);
    const before = orderCount();
    const res = await app.post('/checkout', { ...address, key, total }, basket(value));
    assert.equal(res.status, 303);
    assert.equal(res.headers.get('location'), '/basket?refused=stock');
    assert.equal(cookieOf(res), '');
    assert.equal(orderCount(), before);
  });

  test('the price changes while the visitor writes the address: the new total, and no order', async () => {
    const value = `${id('glass-teapot')}:1`;
    const { key, total } = await openCheckout(value);
    app.db.prepare("UPDATE products SET price_cents = 80000 WHERE slug = 'glass-teapot'").run();
    const before = orderCount();
    const res = await app.post('/checkout', { ...address, key, total }, basket(value));
    assert.equal(res.status, 409);
    const body = await res.text();
    assert.match(body, /The total changed while you were on this page\./);
    // 800 + 99 = 899 Kč, and the form holds the new total and the address.
    assert.match(body, /<dd data-total>899\sKč<\/dd>/);
    assert.match(body, /name="total" value="89900"/);
    assert.match(body, /value="Lipová 12"/);
    assert.equal(orderCount(), before);
  });

  test('an empty basket at the post goes back to the basket page', async () => {
    const { key, total } = await openCheckout(`${id('sencha')}:1`);
    const res = await app.post('/checkout', { ...address, key, total });
    assert.equal(res.status, 303);
    assert.equal(res.headers.get('location'), '/basket');
  });

  test('refuses an order from another site', async () => {
    const value = `${id('sencha')}:1`;
    const { key, total } = await openCheckout(value);
    const before = orderCount();
    const res = await app.post(
      '/checkout',
      { ...address, key, total },
      { ...basket(value), 'sec-fetch-site': 'cross-site' },
    );
    assert.equal(res.status, 403);
    assert.equal(orderCount(), before);
  });

  test('refuses a form with no key or no total', async () => {
    const value = basket(`${id('sencha')}:1`);
    assert.equal((await app.post('/checkout', { ...address, total: '100' }, value)).status, 400);
    assert.equal((await app.post('/checkout', { ...address, key: 'short', total: '100' }, value)).status, 400);
    assert.equal((await app.post('/checkout', { ...address, key: newToken() }, value)).status, 400);
  });

  test('an unknown order page is not found', async () => {
    for (const path of [`/orders/${newToken()}`, '/orders/1', '/orders/', '/orders/a/b']) {
      assert.equal((await app.get(path)).status, 404, path);
    }
  });

  test('the checkout takes GET and POST only', async () => {
    const res = await app.get('/checkout', { method: 'PUT' });
    assert.equal(res.status, 405);
    assert.equal(res.headers.get('allow'), 'GET, HEAD, POST');
  });
});

/** The HTML of one product card on the store page. */
function card(body: string, slug: string): string {
  const start = body.indexOf(`data-product="${slug}"`);
  assert.ok(start > 0, `the page has a card for ${slug}`);
  return body.slice(start, body.indexOf('</li>', start));
}
