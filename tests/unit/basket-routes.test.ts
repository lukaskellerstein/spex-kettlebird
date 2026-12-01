import { test } from 'node:test';
import assert from 'node:assert/strict';
import { NBSP, asNew, basketCookies, cookieHeader, gyokuro, konvice, newApp, postForm, sencha } from './fixtures.ts';

function setup() {
  return newApp([asNew(sencha()), asNew(gyokuro()), asNew(konvice())]);
}

// The one `basket` Set-Cookie line of an answer, or undefined. Every answer
// may have at most one: with two, the browser can keep the old value.
function basketLine(res: Response): string | undefined {
  const lines = basketCookies(res);
  assert.ok(lines.length <= 1, `at most one basket cookie line, got ${lines.length}`);
  return lines[0];
}

function get(app: ReturnType<typeof setup>['app'], path: string, cookie?: string) {
  return app.request(path, cookie === undefined ? {} : { headers: { cookie } });
}

test('adding sets the basket cookie', async () => {
  const { app } = setup();
  const res = await postForm(app, '/kosik/pridat', { slug: 'sencha-kagoshima' });
  assert.equal(res.status, 303);
  assert.equal(res.headers.get('location'), '/#sencha-kagoshima');
  const line = basketLine(res);
  assert.ok(line, 'a basket cookie is set');
  assert.ok(line.startsWith('basket=sencha-kagoshima%3A1;'), line);
  assert.match(line, /Max-Age=7200/);
  assert.match(line, /Path=\//);
  assert.match(line, /HttpOnly/);
  assert.match(line, /SameSite=Lax/);
  assert.doesNotMatch(line, /Secure/);
});

test('adding again counts up', async () => {
  const { app } = setup();
  const res = await postForm(app, '/kosik/pridat', { slug: 'sencha-kagoshima' }, { cookie: cookieHeader('sencha-kagoshima:1') });
  assert.ok(basketLine(res)?.startsWith('basket=sencha-kagoshima%3A2;'));
});

test('adding stops at the stock', async () => {
  const { app } = setup();
  const res = await postForm(app, '/kosik/pridat', { slug: 'litinova-konvice' }, { cookie: cookieHeader('litinova-konvice:3') });
  assert.equal(res.status, 303);
  assert.ok(basketLine(res)?.startsWith('basket=litinova-konvice%3A3;'));
});

test('an item out of stock is not added', async () => {
  const { app } = setup();
  const res = await postForm(app, '/kosik/pridat', { slug: 'gyokuro' });
  assert.equal(res.status, 303);
  assert.equal(res.headers.get('location'), '/#gyokuro');
  assert.equal(basketLine(res), undefined);
});

test('an unknown slug goes back to the store', async () => {
  const { app } = setup();
  const res = await postForm(app, '/kosik/pridat', { slug: 'nope' });
  assert.equal(res.status, 303);
  assert.equal(res.headers.get('location'), '/');
  assert.equal(basketLine(res), undefined);
});

test('a hand-made form changes nothing', async () => {
  const { app } = setup();

  const empty = await postForm(app, '/kosik/pridat', {});
  assert.equal(empty.status, 303);
  assert.equal(empty.headers.get('location'), '/');
  assert.equal(basketLine(empty), undefined);

  const twice = await app.request('/kosik/pridat', {
    method: 'POST',
    headers: { 'content-type': 'application/x-www-form-urlencoded', origin: 'http://localhost' },
    body: 'slug=a&slug=sencha-kagoshima',
  });
  assert.equal(twice.status, 303);
  basketLine(twice);

  const form = new FormData();
  form.append('slug', new Blob(['sencha-kagoshima']), 'slug.txt');
  const file = await app.request('/kosik/pridat', { method: 'POST', headers: { origin: 'http://localhost' }, body: form });
  assert.equal(file.status, 303);
  assert.equal(file.headers.get('location'), '/');
  assert.equal(basketLine(file), undefined);
});

// A body that says it is multipart but is not. Browsers never send this,
// but a hand-made request must still get the normal answer, not a 500.
test('a broken form body changes nothing', async () => {
  const { app } = setup();
  const cookie = cookieHeader('sencha-kagoshima:1');
  for (const [path, location] of [
    ['/kosik/pridat', '/'],
    ['/kosik/zmenit', '/kosik'],
    ['/kosik/odebrat', '/kosik'],
  ] as const) {
    for (const contentType of ['multipart/form-data; boundary=xyz', 'multipart/form-data']) {
      const res = await app.request(path, {
        method: 'POST',
        headers: { 'content-type': contentType, origin: 'http://localhost', cookie },
        body: 'garbage',
      });
      assert.equal(res.status, 303, `${path} ${contentType}`);
      assert.equal(res.headers.get('location'), location);
      assert.ok(basketLine(res)?.startsWith('basket=sencha-kagoshima%3A1;'), `${path} ${contentType}`);
    }
  }
});

test('a form from another site is refused', async () => {
  const { app } = setup();
  const foreign = await postForm(app, '/kosik/pridat', { slug: 'sencha-kagoshima' }, { origin: 'http://evil.example' });
  assert.equal(foreign.status, 403);
  assert.equal(basketLine(foreign), undefined);
  const none = await postForm(app, '/kosik/pridat', { slug: 'sencha-kagoshima' }, { origin: null });
  assert.equal(none.status, 403);
  assert.equal(basketLine(none), undefined);
});

test('a page with no basket sets no cookie', async () => {
  const { app } = setup();
  const res = await get(app, '/');
  assert.equal(res.status, 200);
  assert.equal(basketLine(res), undefined);
});

test('every page restarts the 2 hours', async () => {
  const { app } = setup();
  for (const path of ['/', '/nope']) {
    const res = await get(app, path, cookieHeader('sencha-kagoshima:2'));
    const line = basketLine(res);
    assert.ok(line !== undefined && line.startsWith('basket=sencha-kagoshima%3A2;'), `${path}: ${line}`);
    assert.match(line, /Max-Age=7200/);
  }
});

test('photos and the stylesheet leave the cookie alone', async () => {
  const { app } = setup();
  const res = await get(app, '/styles.css', cookieHeader('sencha-kagoshima:2'));
  assert.equal(res.status, 200);
  assert.equal(basketLine(res), undefined);
});

test('a broken cookie is deleted', async () => {
  const { app } = setup();
  for (const cookie of ['basket=%E0%A4%A', cookieHeader('nope:1'), cookieHeader('x'.repeat(5000))]) {
    const res = await get(app, '/', cookie);
    assert.equal(res.status, 200, cookie.slice(0, 30));
    const line = basketLine(res);
    assert.ok(line !== undefined && line.startsWith('basket=;'), `${cookie.slice(0, 30)}: ${line}`);
    assert.match(line, /Max-Age=0/);
  }
});

test('the header links to the basket', async () => {
  const { app } = setup();
  const empty = await (await get(app, '/')).text();
  assert.ok(empty.includes('href="/kosik"'));
  assert.ok(empty.includes('Košík (0)'));

  const cookie = cookieHeader('sencha-kagoshima:2,litinova-konvice:1');
  const full = await (await get(app, '/', cookie)).text();
  assert.ok(full.includes('Košík (3)'));

  const notFound = await get(app, '/nope', cookie);
  assert.equal(notFound.status, 404);
  assert.ok((await notFound.text()).includes('Košík (3)'));
});

test('the basket page answers', async () => {
  const { app } = setup();
  const res = await get(app, '/kosik');
  assert.equal(res.status, 200);
  assert.ok((await res.text()).includes('<title>Košík — Kettlebird</title>'));
});

async function change(app: ReturnType<typeof setup>['app'], cookie: string, slug: string, amount: string) {
  const res = await postForm(app, '/kosik/zmenit', { slug, amount }, { cookie });
  assert.equal(res.status, 303);
  assert.equal(res.headers.get('location'), '/kosik');
  return basketLine(res);
}

test('change an amount', async () => {
  const { app } = setup();
  const cookie = cookieHeader('sencha-kagoshima:1');
  assert.ok((await change(app, cookie, 'sencha-kagoshima', '3'))?.startsWith('basket=sencha-kagoshima%3A3;'));
  assert.ok((await change(app, cookie, 'sencha-kagoshima', '50'))?.startsWith('basket=sencha-kagoshima%3A12;'));
  assert.ok((await change(app, cookie, 'sencha-kagoshima', '03'))?.startsWith('basket=sencha-kagoshima%3A3;'));
});

test('amount 0 removes the line', async () => {
  const { app } = setup();
  const line = await change(app, cookieHeader('sencha-kagoshima:1,litinova-konvice:1'), 'sencha-kagoshima', '0');
  assert.ok(line?.startsWith('basket=litinova-konvice%3A1;'), line);
});

test('odd amounts change nothing', async () => {
  const { app } = setup();
  const cookie = cookieHeader('sencha-kagoshima:1');
  for (const amount of ['3e2', '1.5', '-1', ' 3', '+3', '1000', 'abc', '']) {
    const line = await change(app, cookie, 'sencha-kagoshima', amount);
    assert.ok(line?.startsWith('basket=sencha-kagoshima%3A1;'), `${JSON.stringify(amount)}: ${line}`);
  }

  const form = new FormData();
  form.append('slug', 'sencha-kagoshima');
  form.append('amount', new Blob(['3']), 'amount.txt');
  const res = await app.request('/kosik/zmenit', { method: 'POST', headers: { origin: 'http://localhost', cookie }, body: form });
  assert.equal(res.status, 303);
  assert.ok(basketLine(res)?.startsWith('basket=sencha-kagoshima%3A1;'));
});

test('a sold-out line changes only by removal', async () => {
  const { app } = setup();
  const cookie = cookieHeader('gyokuro:2');
  assert.ok((await change(app, cookie, 'gyokuro', '1'))?.startsWith('basket=gyokuro%3A2;'));
  const removed = await change(app, cookie, 'gyokuro', '0');
  assert.ok(removed !== undefined && removed.startsWith('basket=;'), removed);
  assert.match(removed, /Max-Age=0/);
});

test('remove the last line deletes the cookie', async () => {
  const { app } = setup();
  const res = await postForm(app, '/kosik/odebrat', { slug: 'sencha-kagoshima' }, { cookie: cookieHeader('sencha-kagoshima:1') });
  assert.equal(res.status, 303);
  assert.equal(res.headers.get('location'), '/kosik');
  const line = basketLine(res);
  assert.ok(line !== undefined && line.startsWith('basket=;'), line);
  assert.match(line, /Max-Age=0/);
});

test('the price comes from the database', async () => {
  const { app, db } = setup();
  const cookie = cookieHeader('sencha-kagoshima:2');
  assert.ok((await (await get(app, '/kosik', cookie)).text()).includes(`440${NBSP}Kč`));
  db.prepare("UPDATE products SET price_halere = 25000 WHERE slug = 'sencha-kagoshima'").run();
  assert.ok((await (await get(app, '/kosik', cookie)).text()).includes(`500${NBSP}Kč`));
});

test('the stock changes under the basket', async () => {
  const { app, db } = setup();
  const cookie = cookieHeader('sencha-kagoshima:5');
  const setStock = (stock: number) =>
    db.prepare("UPDATE products SET stock = ? WHERE slug = 'sencha-kagoshima'").run(stock);

  setStock(2);
  const lowered = await get(app, '/kosik', cookie);
  const loweredBody = await lowered.text();
  assert.ok(loweredBody.includes('value="2"'));
  assert.ok(loweredBody.includes(`Máme jen 2${NBSP}ks.`));
  assert.ok(basketLine(lowered)?.startsWith('basket=sencha-kagoshima%3A2;'));

  setStock(0);
  const soldOut = await get(app, '/kosik', cookie);
  assert.ok((await soldOut.text()).includes('Není skladem'));
  assert.ok(basketLine(soldOut)?.startsWith('basket=sencha-kagoshima%3A5;'));

  setStock(3);
  const restocked = await (await get(app, '/kosik', cookie)).text();
  assert.ok(restocked.includes('value="3"'));
  assert.ok(restocked.includes('max="3"'));
});
