import assert from 'node:assert/strict';
import type { IncomingMessage } from 'node:http';
import { describe, test } from 'node:test';
import { isFromThisSite, readCookie } from '../../src/http.ts';

const request = (headers: Record<string, string>) => ({ headers }) as unknown as IncomingMessage;

describe('readCookie', () => {
  test('finds one cookie among others', () => {
    const req = request({ cookie: 'a=1; basket=4:2|11:1; b=2' });
    assert.equal(readCookie(req, 'basket'), '4:2|11:1');
    assert.equal(readCookie(req, 'a'), '1');
  });

  test('gives undefined when the cookie is not there', () => {
    assert.equal(readCookie(request({}), 'basket'), undefined);
    assert.equal(readCookie(request({ cookie: 'mybasket=1' }), 'basket'), undefined);
  });
});

describe('isFromThisSite', () => {
  test('accepts a form from this store', () => {
    assert.equal(isFromThisSite(request({ 'sec-fetch-site': 'same-origin' })), true);
    assert.equal(isFromThisSite(request({ host: 'localhost:3000', origin: 'http://localhost:3000' })), true);
  });

  test('refuses a form from another site', () => {
    assert.equal(isFromThisSite(request({ 'sec-fetch-site': 'cross-site' })), false);
    assert.equal(isFromThisSite(request({ 'sec-fetch-site': 'same-site' })), false);
    assert.equal(isFromThisSite(request({ host: 'localhost:3000', origin: 'https://evil.example' })), false);
    assert.equal(isFromThisSite(request({ host: 'localhost:3000', origin: 'null' })), false);
  });

  test('trusts Sec-Fetch-Site over Origin', () => {
    const req = request({
      host: 'localhost:3000',
      origin: 'http://localhost:3000',
      'sec-fetch-site': 'cross-site',
    });
    assert.equal(isFromThisSite(req), false);
  });

  test('accepts a request with neither header: it is not a browser form', () => {
    assert.equal(isFromThisSite(request({ host: 'localhost:3000' })), true);
  });
});
