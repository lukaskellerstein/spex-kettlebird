// Story 1.3: the request and response helpers E02 and E03 build on, through
// routes a test registers.

import assert from 'node:assert/strict';
import { createHash, randomBytes } from 'node:crypto';
import { afterEach, describe, test } from 'node:test';
import type { Router } from '../../src/web/kernel/index.ts';
import { deleteCookie, html, respond, setCookie } from '../../src/web/kernel/index.ts';
import type { TestApp } from '../harness.ts';
import { startTestApp } from '../harness.ts';

const apps: TestApp[] = [];
afterEach(async () => {
  for (const app of apps.splice(0)) await app.close();
});

const thirtyDays = 30 * 24 * 60 * 60;

function sha256(bytes: Uint8Array): string {
  return createHash('sha256').update(bytes).digest('hex');
}

// Routes that report, as JSON, what the kernel's helpers gave them.
function helperRoutes(router: Router): void {
  router.get('/test/query', ({ query }) => respond.text(JSON.stringify([...query])), { label: 'system' });
  router.get('/test/cookies', ({ cookies }) => respond.text(JSON.stringify(Object.entries(cookies))), { label: 'system' });
  router.get('/test/ip', ({ clientIp }) => respond.text(clientIp), { label: 'system' });
  router.post('/test/form', (request) => respond.text(JSON.stringify([...request.form()])), { label: 'system', body: 'form' });
  router.post(
    '/test/raw',
    (request) => {
      const bytes = request.rawBody();
      return respond.text(JSON.stringify({ length: bytes.byteLength, sha256: sha256(bytes) }));
    },
    { label: 'system', body: 'raw' },
  );
  router.post(
    '/test/multipart',
    async (request) => {
      const fields: unknown[] = [];
      for (const [name, value] of request.multipart()) {
        if (typeof value === 'string') fields.push([name, value]);
        else fields.push([name, { name: value.name, type: value.type, size: value.size, sha256: sha256(new Uint8Array(await value.arrayBuffer())) }]);
      }
      return respond.text(JSON.stringify(fields));
    },
    { label: 'system', body: { multipart: { maxBytes: 2 * 1024 * 1024 } } },
  );
  router.post('/test/body-kind', (request) => respond.text(String(request.form())), { label: 'system', body: 'raw' });
  router.get(
    '/test/set-cookies',
    () =>
      respond.html(html`<p>set</p>`, {
        cookies: [
          setCookie('kb_basket', '12:1,7:2', { maxAgeSeconds: thirtyDays }),
          setCookie('kb_owner', 'token value', { path: '/admin' }),
        ],
      }),
    { label: 'system' },
  );
  router.get(
    '/test/delete-cookies',
    () => respond.text('gone', { cookies: [deleteCookie('kb_basket'), deleteCookie('kb_owner', { path: '/admin' })] }),
    { label: 'system' },
  );
  router.post(
    '/test/redirect',
    () => respond.redirect('/basket?added=1', { cookies: [setCookie('kb_basket', '3:1', { maxAgeSeconds: thirtyDays })] }),
    { label: 'system', body: 'form' },
  );
  router.get('/test/redirect-away', () => respond.redirect('https://checkout.example/pay/cs_1'), { label: 'system' });
}

async function start(options: Parameters<typeof startTestApp>[0] = {}): Promise<TestApp> {
  const app = await startTestApp({ ...options, routes: helperRoutes });
  apps.push(app);
  return app;
}

const sameOrigin = { 'Sec-Fetch-Site': 'same-origin' };

describe('E01 request and response helpers', () => {
  test('story 1.3 AC 12: a route reads the query string exactly as sent', async () => {
    const app = await start();
    const res = await app.request({ path: '/test/query?a=1&b=x%20y&a=2&c=%C3%BC&empty=&plus=1+2' });
    assert.equal(res.status, 200);
    assert.deepEqual(JSON.parse(res.body), [
      ['a', '1'],
      ['b', 'x y'],
      ['a', '2'],
      ['c', 'ü'],
      ['empty', ''],
      ['plus', '1 2'],
    ]);
    assert.deepEqual(JSON.parse((await app.request({ path: '/test/query' })).body), []);
  });

  test('story 1.3 AC 12: a route reads the cookies sent, decoded, the first of a name winning', async () => {
    const app = await start();
    const res = await app.request({
      path: '/test/cookies',
      headers: { Cookie: 'kb_basket=12%3A1%2C7%3A2; kb_owner=abc; kb_basket=second; broken=%E0%A4%A' },
    });
    assert.deepEqual(JSON.parse(res.body), [
      ['kb_basket', '12:1,7:2'],
      ['kb_owner', 'abc'],
    ]);
    assert.deepEqual(JSON.parse((await app.request({ path: '/test/cookies' })).body), []);
  });

  test('story 1.3 AC 12: a route reads a URL-encoded form exactly as sent', async () => {
    const app = await start();
    const fields = new URLSearchParams([
      ['name', 'Gaiwan ünï & co'],
      ['qty', '2'],
      ['qty', '3'],
      ['note', 'line one\r\nline two'],
    ]);
    const res = await app.post('/test/form', fields);
    assert.equal(res.status, 200);
    assert.deepEqual(JSON.parse(await res.text()), [...fields]);
  });

  test('story 1.3 AC 12: a route reads a multipart form with a file, byte for byte', async () => {
    const app = await start();
    const bytes = new Uint8Array(randomBytes(300_000));
    const form = new FormData();
    form.set('alt', 'A gaiwan, side view');
    form.set('photo', new Blob([bytes], { type: 'image/png' }), 'gaiwan.png');
    const res = await app.get('/test/multipart', { method: 'POST', headers: sameOrigin, body: form });
    assert.equal(res.status, 200);
    assert.deepEqual(JSON.parse(await res.text()), [
      ['alt', 'A gaiwan, side view'],
      ['photo', { name: 'gaiwan.png', type: 'image/png', size: bytes.byteLength, sha256: sha256(bytes) }],
    ]);
  });

  test('story 1.3 AC 12: a route reads a raw body byte for byte, whatever its type', async () => {
    const app = await start();
    const bytes = new Uint8Array(randomBytes(50_000));
    for (const contentType of ['application/json', 'application/octet-stream']) {
      const res = await app.request({ method: 'POST', path: '/test/raw', headers: { ...sameOrigin, 'Content-Type': contentType }, body: bytes });
      assert.equal(res.status, 200);
      assert.deepEqual(JSON.parse(res.body), { length: bytes.byteLength, sha256: sha256(bytes) });
    }
  });

  test('story 1.3 AC 12: a body helper for a kind the route did not declare throws, which is a 500', async () => {
    const app = await start();
    const res = await app.request({ method: 'POST', path: '/test/body-kind', headers: { ...sameOrigin, 'Content-Type': 'text/plain' }, body: 'a=1' });
    assert.equal(res.status, 500);
    assert.ok(app.logs.some((entry) => entry.msg === 'request.failed' && entry.route === '/test/body-kind'));
  });

  test('story 1.3 AC 12: cookies set through the kernel are HttpOnly and SameSite=Lax, with their path and lifetime; Secure only on https', async () => {
    for (const [publicOrigin, secure] of [
      [undefined, ''],
      ['https://shop.example', '; Secure'],
    ] as const) {
      const app = await start(publicOrigin === undefined ? {} : { publicOrigin });
      const set = await app.request({ path: '/test/set-cookies' });
      assert.equal(set.status, 200);
      assert.deepEqual(set.headers['set-cookie'], [
        `kb_basket=12%3A1%2C7%3A2; Path=/; Max-Age=2592000; HttpOnly; SameSite=Lax${secure}`,
        `kb_owner=token%20value; Path=/admin; HttpOnly; SameSite=Lax${secure}`,
      ]);
      const deleted = await app.request({ path: '/test/delete-cookies' });
      assert.deepEqual(deleted.headers['set-cookie'], [
        `kb_basket=; Path=/; Max-Age=0; HttpOnly; SameSite=Lax${secure}`,
        `kb_owner=; Path=/admin; Max-Age=0; HttpOnly; SameSite=Lax${secure}`,
      ]);
      assert.equal(deleted.body, 'gone');
    }
  });

  test('story 1.3 AC 12: a redirect answers 303 with the Location it was given, and its cookies', async () => {
    const app = await start();
    // Over node:http, which does not follow it.
    const raw = await app.request({
      method: 'POST',
      path: '/test/redirect',
      headers: { ...sameOrigin, 'Content-Type': 'application/x-www-form-urlencoded' },
      body: 'a=1',
    });
    assert.equal(raw.status, 303);
    assert.equal(raw.headers.location, '/basket?added=1');
    assert.equal(raw.headers['content-length'], '0');
    assert.deepEqual(raw.headers['set-cookie'], ['kb_basket=3%3A1; Path=/; Max-Age=2592000; HttpOnly; SameSite=Lax']);
    const away = await app.request({ path: '/test/redirect-away' });
    assert.equal(away.status, 303);
    assert.equal(away.headers.location, 'https://checkout.example/pay/cs_1');
  });
});

describe('E01 client address', () => {
  const forwarded = { 'X-Forwarded-For': '203.0.113.9, 198.51.100.7' };

  test('story 1.3 AC 13: with TRUST_PROXY=1 the route sees the rightmost X-Forwarded-For entry', async () => {
    const app = await start({ trustProxy: true });
    assert.equal((await app.request({ path: '/test/ip', headers: forwarded })).body, '198.51.100.7');
    assert.equal((await app.request({ path: '/test/ip', headers: { 'X-Forwarded-For': ['203.0.113.9', '198.51.100.8 , '] } })).body, '198.51.100.8');
    // No header: the socket's address.
    assert.equal((await app.request({ path: '/test/ip' })).body, '127.0.0.1');
  });

  test('story 1.3 AC 13: without TRUST_PROXY=1 the route sees the socket’s address', async () => {
    const app = await start();
    assert.equal((await app.request({ path: '/test/ip', headers: forwarded })).body, '127.0.0.1');
  });
});
