import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import type { RouteHandler, RouteMatch } from './index.ts';
import { createRouter, html, requestPath, requestQuery, respond } from './index.ts';

const ok: RouteHandler = () => respond.html(html`ok`);

function patternOf(match: RouteMatch): string | undefined {
  return match.kind === 'found' ? match.route.pattern : undefined;
}

describe('router', () => {
  test('AC 14: an unknown path matches nothing, including //x and malformed percent-encoding', () => {
    const router = createRouter();
    router.get('/', ok, { label: 'shop' });
    for (const path of ['/nope', '//x', '/%E0%A4%A', 'x', '', '*']) {
      assert.deepEqual(router.match('GET', path), { kind: 'not-found' }, JSON.stringify(path));
    }
  });

  test('router: :name needs one non-empty segment that percent-decodes', () => {
    const router = createRouter();
    router.get('/product/:slug', ok, { label: 'shop' });
    for (const path of ['/product', '/product/', '/product/a/b', '/product/%E0%A4%A']) {
      assert.deepEqual(router.match('GET', path), { kind: 'not-found' }, JSON.stringify(path));
    }
  });

  test('router: the root route matches /, and keeps its timing label', () => {
    const router = createRouter();
    router.get('/', ok, { label: 'shop' });
    const match = router.match('GET', '/');
    assert.equal(match.kind, 'found');
    assert.equal(match.kind === 'found' && match.route.label, 'shop');
    assert.equal(patternOf(match), '/');
  });

  test('router: :name captures one segment, percent-decoded; literals compare as written', () => {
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

  test('router: the most specific route wins, whatever the registration order', () => {
    for (const order of ['param first', 'literal first']) {
      const router = createRouter();
      const param = () => router.get('/admin/products/:id', ok, { label: 'admin' });
      const literal = () => router.get('/admin/products/new', ok, { label: 'admin' });
      if (order === 'param first') {
        param();
        literal();
      } else {
        literal();
        param();
      }
      assert.equal(patternOf(router.match('GET', '/admin/products/new')), '/admin/products/new', order);
      assert.equal(patternOf(router.match('HEAD', '/admin/products/new')), '/admin/products/new', order);
      assert.equal(patternOf(router.match('GET', '/admin/products/7')), '/admin/products/:id', order);
    }

    const router = createRouter();
    router.get('/:kind/teapots', ok, { label: 'shop' });
    router.get('/shop/:item', ok, { label: 'shop' });
    // The first position that differs decides: a literal `shop` beats `:kind`.
    assert.equal(patternOf(router.match('GET', '/shop/teapots')), '/shop/:item');
    assert.equal(patternOf(router.match('GET', '/green/teapots')), '/:kind/teapots');
  });

  test('router: a specific route for another method does not hide a matching route for this one', () => {
    const router = createRouter();
    router.get('/admin/products/:id', ok, { label: 'admin' });
    router.add('POST', '/admin/products/new', ok, { label: 'admin' });
    assert.equal(patternOf(router.match('GET', '/admin/products/new')), '/admin/products/:id');
    assert.equal(patternOf(router.match('POST', '/admin/products/new')), '/admin/products/new');
  });

  test('router: an explicit HEAD route wins over the GET route of the same shape', () => {
    const router = createRouter();
    const head: RouteHandler = () => respond.html(html`head`);
    router.get('/x/:a', ok, { label: 'shop' });
    router.add('HEAD', '/x/:b', head, { label: 'shop' });
    const match = router.match('HEAD', '/x/1');
    assert.equal(match.kind === 'found' && match.route.handler, head);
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

  test('router: the path is the request-target up to ? or #', () => {
    assert.equal(requestPath('/?a=1'), '/');
    assert.equal(requestPath('/x#frag'), '/x');
    assert.equal(requestPath('//evil.example/x?y'), '//evil.example/x');
    assert.equal(requestPath('/plain'), '/plain');
  });

  test('router: a route cannot be registered twice, and patterns are checked', () => {
    const router = createRouter();
    router.get('/', ok, { label: 'shop' });
    assert.throws(() => router.get('/', ok, { label: 'shop' }), /registered twice/);
    assert.throws(() => router.get('no-slash', ok, { label: 'shop' }), /must start with/);
    assert.throws(() => router.get('/a/:1bad', ok, { label: 'shop' }), /bad route parameter/);
    assert.throws(() => router.add('get', '/x', ok, { label: 'shop' }), /bad route method/);
  });

  test('router: post registers a POST route, with its body kind', () => {
    const router = createRouter();
    router.post('/basket', ok, { label: 'shop', body: 'form' });
    router.post('/payments/webhook', ok, { label: 'system', body: 'raw' });
    router.post('/admin/photos', ok, { label: 'admin', body: { multipart: { maxBytes: 2 * 1024 * 1024 } } });
    router.post('/plain', ok, { label: 'shop' });
    const basket = router.match('POST', '/basket');
    assert.equal(basket.kind === 'found' && basket.route.body, 'form');
    const photos = router.match('POST', '/admin/photos');
    assert.deepEqual(photos.kind === 'found' && photos.route.body, { multipart: { maxBytes: 2 * 1024 * 1024 } });
    const plain = router.match('POST', '/plain');
    assert.equal(plain.kind === 'found' && plain.route.body, undefined);
    assert.deepEqual(router.match('GET', '/basket'), { kind: 'method-not-allowed', allow: ['POST'] });
  });

  test('router: GET and HEAD routes take no body; a multipart cap must be a positive integer', () => {
    const router = createRouter();
    assert.throws(() => router.get('/x', ok, { label: 'shop', body: 'form' }), /takes no body/);
    assert.throws(() => router.add('HEAD', '/x', ok, { label: 'shop', body: 'raw' }), /takes no body/);
    for (const maxBytes of [0, -1, 1.5, Number.NaN]) {
      assert.throws(() => router.post('/p', ok, { label: 'admin', body: { multipart: { maxBytes } } }), /positive integer/);
    }
  });

  test('router: the query is the request-target after ? and before #', () => {
    assert.deepEqual([...requestQuery('/p?a=1&b=x%20y&a=2')], [
      ['a', '1'],
      ['b', 'x y'],
      ['a', '2'],
    ]);
    assert.deepEqual([...requestQuery('/p?a=1#b=2')], [['a', '1']]);
    assert.deepEqual([...requestQuery('/p#x?a=1')], []);
    assert.deepEqual([...requestQuery('/p')], []);
    assert.deepEqual([...requestQuery('/p?')], []);
  });

  test('router: two routes of one method and one shape are refused, whatever their param names', () => {
    const router = createRouter();
    router.get('/p/:slug', ok, { label: 'shop' });
    assert.throws(() => router.get('/p/:id', ok, { label: 'shop' }), /registered twice/);
    router.add('POST', '/p/:id', ok, { label: 'shop' });
    router.get('/p/new', ok, { label: 'shop' });
    router.get('/q/:id', ok, { label: 'shop' });
    assert.equal(patternOf(router.match('GET', '/p/x')), '/p/:slug');
  });
});
