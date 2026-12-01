import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import type { CatalogStore } from '../../src/db/catalog-store.ts';
import { createApp } from '../../src/web/app.ts';

const emptyStore: CatalogStore = {
  listProducts: () => [],
  getPhoto: () => undefined,
};

const CSP =
  "default-src 'self'; img-src 'self'; style-src 'self'; object-src 'none'; base-uri 'none'; frame-ancestors 'none'";

function checkSecurityHeaders(res: Response): void {
  assert.equal(res.headers.get('Content-Security-Policy'), CSP);
  assert.equal(res.headers.get('X-Content-Type-Options'), 'nosniff');
  assert.equal(res.headers.get('Referrer-Policy'), 'no-referrer');
  assert.equal(res.headers.get('Set-Cookie'), null);
}

describe('app frame (contracts/http-routes.md)', () => {
  const app = createApp({ store: emptyStore });

  it('serves the stylesheet', async () => {
    const res = await app.request('/static/styles.css');
    assert.equal(res.status, 200);
    assert.equal(res.headers.get('Content-Type'), 'text/css; charset=utf-8');
    assert.equal(res.headers.get('Cache-Control'), 'public, max-age=300');
    checkSecurityHeaders(res);
    assert.ok((await res.text()).length > 0);
  });

  it('HEAD on the stylesheet gives 200 and no body', async () => {
    const res = await app.request('/static/styles.css', { method: 'HEAD' });
    assert.equal(res.status, 200);
    checkSecurityHeaders(res);
    assert.equal(await res.text(), '');
  });

  for (const path of ['/static/missing.css', '/static/%2e%2e/package.json', '/nope']) {
    it(`GET ${path} gives the not-found page`, async () => {
      const res = await app.request(path);
      assert.equal(res.status, 404);
      assert.equal(res.headers.get('Content-Type'), 'text/html; charset=utf-8');
      checkSecurityHeaders(res);
      const body = await res.text();
      assert.ok(body.includes('<title>Kettlebird — page not found</title>'));
      assert.ok(body.includes('<p>This page does not exist.</p>'));
      assert.ok(body.includes('<p><a href="/">Go to the store</a></p>'));
      assert.ok(!body.includes('"name": "kettlebird"'));
    });
  }

  it('POST to an unknown path gives 404 or 405', async () => {
    const res = await app.request('/nope', { method: 'POST' });
    assert.ok([404, 405].includes(res.status));
    checkSecurityHeaders(res);
  });

  it('the page frame (contracts/store-page.md → Page frame)', async () => {
    const body = await (await app.request('/nope')).text();
    assert.ok(body.startsWith('<!doctype html>'));
    assert.ok(body.includes('<html lang="en">'));
    assert.ok(body.includes('<meta charset="utf-8">'));
    assert.ok(
      body.includes('<meta name="viewport" content="width=device-width, initial-scale=1">'),
    );
    assert.ok(body.includes('<link rel="stylesheet" href="/static/styles.css">'));
    assert.match(
      body,
      /<header>\s*<h1>Kettlebird<\/h1>\s*<p>Loose-leaf tea, teapots and cups\.<\/p>\s*<\/header>/,
    );
    assert.match(body, /<main>[\s\S]*<\/main>/);
    assert.ok(!body.includes('<script'));
    assert.ok(!body.includes('style='));
  });
});
