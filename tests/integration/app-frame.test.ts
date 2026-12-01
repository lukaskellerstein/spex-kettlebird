import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import type { CatalogStore } from '../../src/db/catalog-store.ts';
import { createApp } from '../../src/web/app.ts';

const emptyStore: CatalogStore = {
  listProducts: () => [],
  getPhoto: () => undefined,
};

// 002 contracts/http-routes.md, research B11.
const CSP =
  "default-src 'self'; script-src 'self'; connect-src 'self'; img-src 'self'; style-src 'self'; object-src 'none'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'";

const SCRIPT_TAG = '<script type="module" src="/static/basket.js"></script>';
const BASKET_NAV =
  '<nav aria-label="Basket"><a class="basket-link" href="/basket">Basket <span class="basket-count">0 items</span></a></nav>';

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
      /<header>\s*<h1>Kettlebird<\/h1>\s*<p>Loose-leaf tea, teapots and cups\.<\/p>\s*<nav aria-label="Basket">[\s\S]*<\/nav>\s*<\/header>/,
    );
    assert.match(body, /<main>[\s\S]*<\/main>/);
    // Only the one module script tag, in <head>. No inline script (research B11).
    assert.equal(body.split('<script').length - 1, 1);
    assert.match(
      body,
      /<head>[\s\S]*<script type="module" src="\/static\/basket\.js"><\/script>[\s\S]*<\/head>/,
    );
    assert.ok(!body.includes('style='));
  });
});

describe('basket link and script on every page (002 FR-007)', () => {
  const failing: CatalogStore = {
    listProducts() {
      throw new Error('SQLITE_IOERR');
    },
    getPhoto: () => undefined,
  };

  const pages: [string, () => Response | Promise<Response>, number][] = [
    ['store page', () => createApp({ store: emptyStore }).request('/'), 200],
    ['closed page', () => createApp({ store: failing }).request('/'), 503],
    ['not-found page', () => createApp({ store: emptyStore }).request('/nope'), 404],
  ];

  for (const [label, get, status] of pages) {
    it(`the ${label} holds the basket link and the script tag`, async (t) => {
      t.mock.method(console, 'error', () => {});
      const res = await get();
      assert.equal(res.status, status);
      const body = await res.text();
      assert.ok(body.includes(BASKET_NAV), 'basket link');
      assert.ok(body.includes(SCRIPT_TAG), 'script tag');
      assert.ok(!body.includes('<form'));
    });
  }

  it('serves the basket scripts as JavaScript', async () => {
    const app = createApp({ store: emptyStore });
    for (const file of ['basket.js', 'basket-core.js']) {
      const res = await app.request(`/static/${file}`);
      assert.equal(res.status, 200, file);
      assert.match(res.headers.get('Content-Type') ?? '', /^(text|application)\/javascript/);
      checkSecurityHeaders(res);
    }
  });
});
