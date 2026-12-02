// Story 1.3: security headers, the Host check, the unsafe-request check and
// the body limits, each refusal proving the route never ran.

import assert from 'node:assert/strict';
import { rmSync } from 'node:fs';
import path from 'node:path';
import { afterEach, describe, test } from 'node:test';
import { seedDevCatalog } from '../../src/catalog/index.ts';
import type { RouteBody, Router } from '../../src/web/kernel/index.ts';
import { contentSecurityPolicy, respond } from '../../src/web/kernel/index.ts';
import type { TestApp, TestResponse } from '../harness.ts';
import { freePort, initArgs, makeTempDir, runCli, spawnStore, startTestApp } from '../harness.ts';

const cleanups: (() => Promise<void> | void)[] = [];
afterEach(async () => {
  for (const cleanup of cleanups.splice(0).reverse()) await cleanup();
});

const ad24Csp = "default-src 'self'; img-src 'self' blob:; form-action 'self'; base-uri 'none'; object-src 'none'; frame-ancestors 'none'";

// AD-21's photo cap, as E03 will open the upload route.
const photoCap = 2 * 1024 * 1024;

const unsafeMethods = ['POST', 'PUT', 'PATCH', 'DELETE'] as const;

type Calls = Record<string, number>;

// Test routes that count their calls: one per unsafe method at /test/unsafe,
// GET /test/count, and one POST route per body kind.
function testRoutes(calls: Calls): (router: Router) => void {
  const counted = (name: string, reply: () => string = () => 'ran') => () => {
    calls[name] = (calls[name] ?? 0) + 1;
    return respond.text(reply());
  };
  return (router) => {
    router.get('/test/count', counted('count'), { label: 'system' });
    for (const method of unsafeMethods) router.add(method, '/test/unsafe', counted(method), { label: 'system' });
    const bodies: [string, RouteBody | undefined][] = [
      ['form', 'form'],
      ['raw', 'raw'],
      ['photo', { multipart: { maxBytes: photoCap } }],
      ['plain', undefined],
    ];
    for (const [name, body] of bodies) {
      router.post(
        `/test/${name}`,
        (request) => {
          calls[name] = (calls[name] ?? 0) + 1;
          if (body === 'form') return respond.text(`form ${request.form().toString().length}`);
          if (body === 'raw') return respond.text(`raw ${request.rawBody().byteLength}`);
          if (typeof body === 'object') {
            const photo = request.multipart().get('photo');
            return respond.text(`photo ${photo instanceof File ? photo.size : -1}`);
          }
          return respond.text('plain');
        },
        body === undefined ? { label: 'system' } : { label: 'system', body },
      );
    }
  };
}

async function start(options: Parameters<typeof startTestApp>[0] = {}): Promise<{ app: TestApp; calls: Calls }> {
  const calls: Calls = {};
  const app = await startTestApp({ ...options, routes: testRoutes(calls) });
  cleanups.push(() => app.close());
  return { app, calls };
}

function totalCalls(calls: Calls): number {
  return Object.values(calls).reduce((sum, count) => sum + count, 0);
}

function assertSecurityHeaders(res: TestResponse, { hsts }: { hsts: boolean }, label: string): void {
  assert.equal(res.headers['x-content-type-options'], 'nosniff', label);
  assert.equal(res.headers['referrer-policy'], 'same-origin', label);
  assert.equal(res.headers['content-security-policy'], ad24Csp, label);
  assert.equal(res.headers['strict-transport-security'], hsts ? 'max-age=31536000' : undefined, label);
}

// The bytes and type of a multipart/form-data body holding one file.
async function multipart(fileBytes: number): Promise<{ contentType: string; bytes: Uint8Array }> {
  const form = new FormData();
  form.set('alt', 'A gaiwan');
  form.set('photo', new Blob([new Uint8Array(fileBytes).fill(7)], { type: 'image/png' }), 'gaiwan.png');
  const request = new Request('http://x.invalid/', { method: 'POST', body: form });
  return { contentType: request.headers.get('content-type') ?? '', bytes: new Uint8Array(await request.arrayBuffer()) };
}

function chunks(bytes: Uint8Array, size = 64 * 1024): Uint8Array[] {
  const out: Uint8Array[] = [];
  for (let at = 0; at < bytes.byteLength; at += size) out.push(bytes.subarray(at, at + size));
  return out;
}

const sameOrigin = { 'Sec-Fetch-Site': 'same-origin' };

describe('E01 guards: security headers', () => {
  test('story 1.3 AC 8: on an https origin a shop page, /health, a static file, a 404, a 403 and a 421 carry HSTS, nosniff, Referrer-Policy and exactly the AD-24 CSP', async () => {
    const { app } = await start({ publicOrigin: 'https://shop.example' });
    assert.equal(contentSecurityPolicy, ad24Csp);
    const cases: [string, Parameters<TestApp['request']>[0], number][] = [
      ['shop page', { path: '/' }, 200],
      ['/health', { path: '/health' }, 200],
      ['static file', { path: '/static/shop.css' }, 200],
      ['404', { path: '/no-such-page' }, 404],
      ['403', { method: 'POST', path: '/test/unsafe' }, 403],
      ['421', { path: '/', headers: { Host: 'evil.example' } }, 421],
    ];
    for (const [label, request, status] of cases) {
      const res = await app.request(request);
      assert.equal(res.status, status, label);
      assertSecurityHeaders(res, { hsts: true }, label);
    }
  });

  test('story 1.3 AC 8: photos keep their own default-src none; sandbox policy, alone', async () => {
    for (const publicOrigin of ['https://shop.example', undefined]) {
      const { app } = await start(publicOrigin === undefined ? {} : { publicOrigin });
      seedDevCatalog(app.db);
      const photo = app.db.prepare('SELECT id, sha256 FROM photos ORDER BY id LIMIT 1').get() as { id: number; sha256: string };
      const res = await app.request({ path: `/photos/${photo.id}-${photo.sha256.slice(0, 8)}.png` });
      assert.equal(res.status, 200);
      assert.equal(res.headers['content-security-policy'], "default-src 'none'; sandbox", String(publicOrigin));
      assert.equal(res.headers['x-content-type-options'], 'nosniff');
      assert.equal(res.headers['cache-control'], 'public, max-age=31536000, immutable');
    }
  });

  test('story 1.3 AC 8: on an http origin (development) no HSTS header is sent', async () => {
    const { app } = await start();
    for (const path of ['/', '/health', '/static/shop.css', '/no-such-page']) {
      const res = await app.request({ path });
      assertSecurityHeaders(res, { hsts: false }, path);
    }
  });
});

describe('E01 guards: Host', () => {
  test('story 1.3 AC 9: with PUBLIC_ORIGIN https://shop.example, a foreign, missing or mismatched Host gets 421 and runs no route', async () => {
    const { app, calls } = await start({ publicOrigin: 'https://shop.example' });
    for (const host of ['evil.example', 'shop.example:8443', 'x@shop.example', 'shop.example.', 'shop.example:80', '127.0.0.1', '']) {
      const res = await app.request({ path: '/test/count', headers: { Host: host } });
      assert.equal(res.status, 421, host);
      assert.equal(res.headers['content-type'], 'text/plain; charset=utf-8', host);
      assert.equal(res.body, 'Misdirected Request\n', host);
    }
    const missing = await app.request({ path: '/test/count', omitHost: true });
    assert.equal(missing.status, 421, 'no Host');
    assert.equal(totalCalls(calls), 0, 'no route ran');

    for (const host of ['shop.example', 'shop.example:443', 'SHOP.example']) {
      const res = await app.request({ path: '/test/count', headers: { Host: host } });
      assert.equal(res.status, 200, host);
    }
    assert.equal(calls.count, 3);
  });

  test('story 1.3 AC 9: in development with no PUBLIC_ORIGIN, http://localhost:<PORT>/ is served and another Host is refused', async () => {
    const dir = makeTempDir('kettlebird-guards-');
    cleanups.push(() => rmSync(dir, { recursive: true, force: true }));
    const port = await freePort();
    const env = { APP_ENV: 'development', PORT: String(port), DATA_FILE: path.join(dir, 'kettlebird.sqlite') };
    assert.equal((await runCli(initArgs(), env)).code, 0);
    const store = spawnStore('src/main.ts', [], env);
    cleanups.push(async () => {
      await store.stop();
    });
    await store.waitForLog('server.listening');

    const served = await fetch(`http://localhost:${port}/`);
    assert.equal(served.status, 200);
    await served.text();
    const refused = await fetch(`http://127.0.0.1:${port}/`);
    assert.equal(refused.status, 421);
    assert.equal(await refused.text(), 'Misdirected Request\n');
    assert.equal((await store.stop()).code, 0);
  });
});

describe('E01 guards: unsafe requests', () => {
  const refusedForms: [string, Record<string, string>][] = [
    ['Sec-Fetch-Site: cross-site', { 'Sec-Fetch-Site': 'cross-site' }],
    ['Sec-Fetch-Site: same-site', { 'Sec-Fetch-Site': 'same-site' }],
    ['Sec-Fetch-Site: something else', { 'Sec-Fetch-Site': 'Same-Origin' }],
    ['no Sec-Fetch-Site, a foreign Origin', { Origin: 'https://evil.example' }],
    ['no Sec-Fetch-Site, Origin null', { Origin: 'null' }],
    ['neither header', {}],
  ];

  test('story 1.3 AC 10: POST, PUT, PATCH and DELETE that are cross-site, same-site, foreign or unmarked get 403 before any route runs', async () => {
    const { app, calls } = await start();
    for (const method of unsafeMethods) {
      for (const [label, headers] of refusedForms) {
        for (const path of ['/test/unsafe', '/no/such/route']) {
          const res = await app.request({ method, path, headers });
          assert.equal(res.status, 403, `${method} ${path} ${label}`);
          assert.equal(res.body, 'Forbidden\n');
        }
      }
    }
    assert.equal(totalCalls(calls), 0, 'no route ran');
  });

  test('kernel: every method but GET and HEAD gets the same check, so a cross-site OPTIONS is refused too', async () => {
    const { app, calls } = await start();
    for (const [label, headers] of refusedForms) {
      const res = await app.request({ method: 'OPTIONS', path: '/test/unsafe', headers });
      assert.equal(res.status, 403, `OPTIONS ${label}`);
    }
    const allowed = await app.request({ method: 'OPTIONS', path: '/test/unsafe', headers: { 'Sec-Fetch-Site': 'same-origin' } });
    assert.equal(allowed.status, 405, 'a same-origin OPTIONS reaches routing');
    for (const method of ['GET', 'HEAD']) {
      const res = await app.request({ method, path: '/test/count', headers: { 'Sec-Fetch-Site': 'cross-site' } });
      assert.equal(res.status, 200, `${method} is safe`);
    }
    assert.equal(calls.count, 2);
    assert.equal(totalCalls(calls), 2);
  });

  test('story 1.3 AC 10: Sec-Fetch-Site same-origin or none, or no Sec-Fetch-Site with Origin equal to PUBLIC_ORIGIN, reaches routing; a path with no route answers 404', async () => {
    const { app, calls } = await start();
    const allowed: [string, Record<string, string>][] = [
      ['Sec-Fetch-Site: same-origin', { 'Sec-Fetch-Site': 'same-origin' }],
      ['Sec-Fetch-Site: none', { 'Sec-Fetch-Site': 'none' }],
      ['Origin: PUBLIC_ORIGIN', { Origin: app.origin }],
    ];
    for (const method of unsafeMethods) {
      for (const [label, headers] of allowed) {
        const res = await app.request({ method, path: '/test/unsafe', headers });
        assert.equal(res.status, 200, `${method} ${label}`);
        const missing = await app.request({ method, path: '/no/such/route', headers });
        assert.equal(missing.status, 404, `${method} ${label} unrouted`);
      }
      assert.equal(calls[method], allowed.length, method);
    }
    // The harness's form post is a same-origin one.
    const posted = await app.post('/test/form', { a: '1' });
    assert.equal(posted.status, 200);
    assert.equal(await posted.text(), 'form 3');
  });
});

describe('E01 guards: bodies', () => {
  test('story 1.3 AC 11: a form body over 64 KiB, a raw body over 1 MiB and a multipart body over the cap plus overhead get 413, declared or streamed, and the route never sees them', async () => {
    const { app, calls } = await start();
    const big = await multipart(photoCap + 70 * 1024);
    const oversized: [string, string, Uint8Array][] = [
      ['/test/form', 'application/x-www-form-urlencoded', new TextEncoder().encode(`a=${'x'.repeat(65_536 - 1)}`)],
      ['/test/raw', 'application/octet-stream', new Uint8Array(1_048_577)],
      ['/test/photo', big.contentType, big.bytes],
    ];
    for (const [path, contentType, bytes] of oversized) {
      for (const [how, body] of [
        ['declared', bytes],
        ['chunked', chunks(bytes)],
      ] as const) {
        const res = await app.request({ method: 'POST', path, headers: { ...sameOrigin, 'Content-Type': contentType }, body });
        assert.equal(res.status, 413, `${path} ${how} ${bytes.byteLength}`);
        assert.equal(res.body, 'Payload Too Large\n');
      }
    }
    assert.equal(totalCalls(calls), 0, 'no route saw a body');

    // At the limit, the route reads exactly what was sent.
    const atLimit: [string, string, Uint8Array, string][] = [
      ['/test/form', 'application/x-www-form-urlencoded', new TextEncoder().encode(`a=${'x'.repeat(65_536 - 2)}`), 'form 65536'],
      ['/test/raw', 'application/octet-stream', new Uint8Array(1_048_576), 'raw 1048576'],
    ];
    const fits = await multipart(photoCap);
    atLimit.push(['/test/photo', fits.contentType, fits.bytes, `photo ${photoCap}`]);
    for (const [path, contentType, bytes, reply] of atLimit) {
      const res = await app.request({ method: 'POST', path, headers: { ...sameOrigin, 'Content-Type': contentType }, body: chunks(bytes) });
      assert.equal(res.status, 200, path);
      assert.equal(res.body, reply, path);
    }
  });

  test('story 1.3 AC 11: a multipart body to a route not opened to multipart, or a body of another type, is refused with 415 before it is read', async () => {
    const { app, calls } = await start();
    const upload = await multipart(1000);
    const refused: [string, string, Uint8Array | string][] = [
      ['/test/form', upload.contentType, upload.bytes],
      ['/test/raw', upload.contentType, upload.bytes],
      ['/test/plain', upload.contentType, upload.bytes],
      ['/test/unsafe', upload.contentType, upload.bytes],
      ['/test/form', 'text/plain', 'a=1'],
      ['/test/form', 'application/json', '{"a":1}'],
      ['/test/photo', 'application/x-www-form-urlencoded', 'a=1'],
      ['/test/photo', 'multipart/mixed; boundary=x', '--x--'],
    ];
    for (const [path, contentType, body] of refused) {
      const res = await app.request({ method: 'POST', path, headers: { ...sameOrigin, 'Content-Type': contentType }, body });
      assert.equal(res.status, 415, `${path} ${contentType}`);
      assert.equal(res.body, 'Unsupported Media Type\n');
    }
    const noType = await app.request({ method: 'POST', path: '/test/form', headers: sameOrigin, body: 'a=1' });
    assert.equal(noType.status, 415, 'a form route needs the form type');
    assert.equal(totalCalls(calls), 0);
  });

  test('story 1.3 AC 11: a malformed multipart body gets 400 and the route never runs', async () => {
    const { app, calls } = await start();
    for (const contentType of ['multipart/form-data; boundary=zzz', 'multipart/form-data']) {
      const res = await app.request({
        method: 'POST',
        path: '/test/photo',
        headers: { ...sameOrigin, 'Content-Type': contentType },
        body: 'this is not multipart',
      });
      assert.equal(res.status, 400, contentType);
      assert.equal(res.body, 'Bad Request\n');
    }
    assert.equal(totalCalls(calls), 0);
  });

  test('kernel: a route that declared no body still runs for a POST that carries a non-multipart body, and never sees it', async () => {
    const { app, calls } = await start();
    const res = await app.request({
      method: 'POST',
      path: '/test/plain',
      headers: { ...sameOrigin, 'Content-Type': 'text/plain' },
      body: 'ignored',
    });
    assert.equal(res.status, 200);
    assert.equal(res.body, 'plain');
    assert.equal(calls.plain, 1);
  });
});
