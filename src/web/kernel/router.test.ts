import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import type { RouteHandler } from './index.ts';
import { createRouter, html, requestPath, respond } from './index.ts';

const ok: RouteHandler = () => respond.html(html`ok`);

describe('router', () => {
  test('AC 14: an unknown path matches nothing, including //x and malformed percent-encoding', () => {
    const router = createRouter();
    router.get('/', ok, { label: 'shop' });
    router.get('/product/:slug', ok, { label: 'shop' });
    for (const path of ['/nope', '//x', '/%E0%A4%A', '/product', '/product/', '/product/a/b', 'x', '', '*']) {
      assert.deepEqual(router.match('GET', path), { kind: 'not-found' }, JSON.stringify(path));
    }
    assert.deepEqual(router.match('GET', '/product/%E0%A4%A'), { kind: 'not-found' });
  });

  test('AC 14: the root route matches /, and keeps its timing label', () => {
    const router = createRouter();
    router.get('/', ok, { label: 'shop' });
    const match = router.match('GET', '/');
    assert.equal(match.kind, 'found');
    assert.equal(match.kind === 'found' && match.route.label, 'shop');
    assert.equal(match.kind === 'found' && match.route.pattern, '/');
  });

  test('AC 14: :name captures one non-empty segment, percent-decoded; literals compare as written', () => {
    const router = createRouter();
    router.get('/product/:slug', ok, { label: 'shop' });
    router.add('POST', '/admin/items/:id/edit', ok, { label: 'admin' });
    const product = router.match('GET', '/product/green%20tea');
    assert.equal(product.kind, 'found');
    assert.deepEqual(product.kind === 'found' && product.params, { slug: 'green tea' });
    const edit = router.match('POST', '/admin/items/7/edit');
    assert.deepEqual(edit.kind === 'found' && [edit.params, edit.route.label], [{ id: '7' }, 'admin']);
    assert.deepEqual(router.match('GET', '/%70roduct/x'), { kind: 'not-found' });
  });

  test('AC 14: HEAD matches GET routes; another method gets the allowed list', () => {
    const router = createRouter();
    router.get('/', ok, { label: 'shop' });
    assert.equal(router.match('HEAD', '/').kind, 'found');
    assert.deepEqual(router.match('POST', '/'), { kind: 'method-not-allowed', allow: ['GET', 'HEAD'] });
    router.add('POST', '/', ok, { label: 'shop' });
    assert.equal(router.match('POST', '/').kind, 'found');
    assert.deepEqual(router.match('DELETE', '/'), { kind: 'method-not-allowed', allow: ['GET', 'HEAD', 'POST'] });
  });

  test('AC 14: the path is the request-target up to ? or #', () => {
    assert.equal(requestPath('/?a=1'), '/');
    assert.equal(requestPath('/x#frag'), '/x');
    assert.equal(requestPath('//evil.example/x?y'), '//evil.example/x');
    assert.equal(requestPath('/plain'), '/plain');
  });

  test('AC 14: a route cannot be registered twice, and patterns are checked', () => {
    const router = createRouter();
    router.get('/', ok, { label: 'shop' });
    assert.throws(() => router.get('/', ok, { label: 'shop' }), /registered twice/);
    assert.throws(() => router.get('no-slash', ok, { label: 'shop' }), /must start with/);
    assert.throws(() => router.get('/a/:1bad', ok, { label: 'shop' }), /bad route parameter/);
    assert.throws(() => router.add('get', '/x', ok, { label: 'shop' }), /bad route method/);
  });
});
