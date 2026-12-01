import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { deleteCookie, parseCookies, renderSetCookie, setCookie } from './cookies.ts';

describe('cookies', () => {
  test('kernel: a cookie is HttpOnly and SameSite=Lax, Secure only on https, with its path and lifetime', () => {
    const basket = setCookie('kb_basket', '12:1,7:2', { maxAgeSeconds: 30 * 24 * 60 * 60 });
    assert.equal(renderSetCookie(basket, { secure: false }), 'kb_basket=12%3A1%2C7%3A2; Path=/; Max-Age=2592000; HttpOnly; SameSite=Lax');
    assert.equal(
      renderSetCookie(basket, { secure: true }),
      'kb_basket=12%3A1%2C7%3A2; Path=/; Max-Age=2592000; HttpOnly; SameSite=Lax; Secure',
    );
    const owner = setCookie('kb_owner', 'tok en;=', { path: '/admin' });
    assert.equal(renderSetCookie(owner, { secure: true }), 'kb_owner=tok%20en%3B%3D; Path=/admin; HttpOnly; SameSite=Lax; Secure');
  });

  test('kernel: deleting a cookie sends an empty value that expires at once, on its path', () => {
    assert.equal(renderSetCookie(deleteCookie('kb_basket'), { secure: false }), 'kb_basket=; Path=/; Max-Age=0; HttpOnly; SameSite=Lax');
    assert.equal(
      renderSetCookie(deleteCookie('kb_owner', { path: '/admin' }), { secure: true }),
      'kb_owner=; Path=/admin; Max-Age=0; HttpOnly; SameSite=Lax; Secure',
    );
  });

  test('kernel: a cookie path must be a plain absolute path, and a lifetime a positive integer', () => {
    for (const path of ['', 'admin', '/admin; Domain=evil.example', '/a b', '/admin\r\nX: y', '/ä']) {
      assert.throws(() => setCookie('kb_owner', 'x', { path }), TypeError, JSON.stringify(path));
      assert.throws(() => deleteCookie('kb_owner', { path }), TypeError, JSON.stringify(path));
    }
    for (const maxAgeSeconds of [0, -1, 1.5, Number.NaN, Number.POSITIVE_INFINITY]) {
      assert.throws(() => setCookie('kb_basket', 'x', { maxAgeSeconds }), TypeError, String(maxAgeSeconds));
    }
    assert.doesNotThrow(() => setCookie('kb_owner', 'x', { path: '/admin/orders_2.x-y' }));
  });

  test('kernel: the Cookie header is read into a prototype-free object, values decoded, the first of a name winning', () => {
    const cookies = parseCookies('kb_basket=12%3A1; theme="dark"; kb_basket=second; bad=%E0%A4%A; noequals; =nameless; __proto__=x; spaced = v a l ');
    assert.equal(Object.getPrototypeOf(cookies), null);
    assert.deepEqual(Object.entries(cookies), [
      ['kb_basket', '12:1'],
      ['theme', 'dark'],
      ['__proto__', 'x'],
      ['spaced', 'v a l'],
    ]);
    assert.deepEqual({ ...parseCookies(undefined) }, {});
    assert.deepEqual({ ...parseCookies('') }, {});
    assert.deepEqual({ ...parseCookies('a=%E0%A4%A; a=ok') }, { a: 'ok' }, 'a value that does not decode is left out');
  });
});
