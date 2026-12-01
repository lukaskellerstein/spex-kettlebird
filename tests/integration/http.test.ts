// Spec store-catalog: Catalog page at the store address; Product photo (the
// photo address); Unknown address. Spec app-runtime: Errors do not show
// internal details. Design D6: headers, methods, static files.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { rawGet, startTestServer } from '../helpers.ts';

test('GET / is the catalog page, with the safety headers', async (t) => {
  const { base } = await startTestServer(t);
  const res = await fetch(`${base}/`);
  assert.equal(res.status, 200);
  assert.equal(res.headers.get('content-type'), 'text/html; charset=utf-8');
  const csp = res.headers.get('content-security-policy') ?? '';
  assert.match(csp, /default-src 'none'/);
  assert.match(csp, /img-src 'self'/);
  assert.match(csp, /style-src 'self'/);
  assert.doesNotMatch(csp, /script-src/);
  assert.equal(res.headers.get('x-content-type-options'), 'nosniff');
  const body = await res.text();
  assert.match(body, /<h1>Kettlebird<\/h1>/);
  assert.match(body, /<title>Kettlebird/);
  assert.ok(body.includes('>sencha</h3>'));
  assert.ok(body.includes('>Assam</h3>'));
});

test('HEAD / has the headers and no body', async (t) => {
  const { base } = await startTestServer(t);
  const res = await fetch(`${base}/`, { method: 'HEAD' });
  assert.equal(res.status, 200);
  assert.equal(await res.text(), '');
});

test('a photo answers 200 with an image type, a sandbox CSP, and an ETag', async (t) => {
  const { base } = await startTestServer(t);
  const page = await (await fetch(`${base}/`)).text();
  const src = /src="(\/photos\/\d+)" alt="sencha"/.exec(page)?.[1];
  assert.ok(src);
  const res = await fetch(`${base}${src}`);
  assert.equal(res.status, 200);
  assert.equal(res.headers.get('content-type'), 'image/svg+xml');
  assert.match(res.headers.get('content-security-policy') ?? '', /sandbox/);
  assert.equal(res.headers.get('cache-control'), 'no-cache');
  assert.match(await res.text(), /^<svg /);

  const etag = res.headers.get('etag');
  assert.match(etag ?? '', /^"[0-9a-f]{64}"$/);
  const again = await fetch(`${base}${src}`, { headers: { 'If-None-Match': etag! } });
  assert.equal(again.status, 304);
  assert.equal(await again.text(), '');
});

test('an unknown photo id is a 404', async (t) => {
  const { base } = await startTestServer(t);
  assert.equal((await fetch(`${base}/photos/99999`)).status, 404);
});

test('static files come only from public/', async (t) => {
  const { base, port } = await startTestServer(t);
  const css = await fetch(`${base}/static/styles.css`);
  assert.equal(css.status, 200);
  assert.equal(css.headers.get('content-type'), 'text/css; charset=utf-8');
  const svg = await fetch(`${base}/static/placeholder.svg`);
  assert.equal(svg.status, 200);
  assert.equal(svg.headers.get('content-type'), 'image/svg+xml');

  for (const bad of ['/static/../package.json', '/static/..%2fpackage.json', '/static/%2e%2e/package.json', '/static/', '/static/nope.css']) {
    const res = await rawGet(port, bad);
    assert.equal(res.status, 404, bad);
    assert.ok(!res.body.includes('"name": "kettlebird"'), bad);
  }
});

test('an unknown address is a 404 page with a link to the catalog', async (t) => {
  const { base } = await startTestServer(t);
  const res = await fetch(`${base}/no-such-page`);
  assert.equal(res.status, 404);
  assert.match(await res.text(), /<a href="\/">/);
});

test('other methods get 405', async (t) => {
  const { base } = await startTestServer(t);
  const res = await fetch(`${base}/`, { method: 'POST', body: 'x' });
  assert.equal(res.status, 405);
  assert.equal(res.headers.get('allow'), 'GET, HEAD');
});

test('a failure inside the store gives a short 500 page; the details go to the console', async (t) => {
  const { base, db } = await startTestServer(t);
  const logged: unknown[][] = [];
  t.mock.method(console, 'error', (...args: unknown[]) => logged.push(args));
  db.close(); // the data file can no longer be read

  const res = await fetch(`${base}/`);
  assert.equal(res.status, 500);
  const body = await res.text();
  assert.match(body, /Something went wrong/);
  assert.doesNotMatch(body, /database|Error|\/Users\/|\/tmp\/|\.ts\b|at /);
  assert.equal(logged.length, 1);
  assert.match(String(logged[0]?.[0]), /GET \/ failed/);
  assert.ok(logged[0]?.[1] instanceof Error);
});
