// Spec basket: Basket changes come only from the store pages (the Origin
// check); Bad basket request (the form rules). Design D4, D5.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { IncomingMessage } from 'node:http';
import { Readable } from 'node:stream';
import { FormError, isSameOrigin, readCookie, readForm } from '../../src/request.ts';

const FORM = 'application/x-www-form-urlencoded';

/** A fake request: a stream of the body chunks, with the given headers. */
function fakeRequest(headers: Record<string, string>, ...chunks: string[]): IncomingMessage {
  const lowered = Object.fromEntries(Object.entries(headers).map(([k, v]) => [k.toLowerCase(), v]));
  return Object.assign(Readable.from(chunks.map((c) => Buffer.from(c))), { headers: lowered }) as unknown as IncomingMessage;
}

async function formError(promise: Promise<unknown>): Promise<FormError> {
  try {
    await promise;
  } catch (err) {
    assert.ok(err instanceof FormError, `not a FormError: ${String(err)}`);
    return err;
  }
  assert.fail('no error');
}

// --- readCookie ---

test('readCookie finds the cookie among other cookies', () => {
  const req = fakeRequest({ Cookie: 'theme=dark; basket=12:2.7:1; other=x' });
  assert.equal(readCookie(req, 'basket'), '12:2.7:1');
});

test('readCookie gives undefined when there is no Cookie header or no such cookie', () => {
  assert.equal(readCookie(fakeRequest({}), 'basket'), undefined);
  assert.equal(readCookie(fakeRequest({ Cookie: 'theme=dark' }), 'basket'), undefined);
  assert.equal(readCookie(fakeRequest({ Cookie: 'mybasket=1:1' }), 'basket'), undefined);
});

test('readCookie gives an empty text for a cookie with no value', () => {
  assert.equal(readCookie(fakeRequest({ Cookie: 'basket=' }), 'basket'), '');
});

// --- isSameOrigin ---

test('an Origin with the same host as the Host header passes', () => {
  assert.equal(isSameOrigin(fakeRequest({ Origin: 'http://127.0.0.1:3100', Host: '127.0.0.1:3100' })), true);
  assert.equal(isSameOrigin(fakeRequest({ Origin: 'http://LOCALHOST:3000', Host: 'localhost:3000' })), true);
});

test('an https Origin with the same host passes too (a proxy in front)', () => {
  assert.equal(isSameOrigin(fakeRequest({ Origin: 'https://shop.example', Host: 'shop.example' })), true);
});

test('another host, another port, null, no Origin or a bad value fails', () => {
  const host = '127.0.0.1:3100';
  for (const origin of ['http://evil.example', 'http://127.0.0.1:3101', 'null', 'not a url', 'file:///x']) {
    assert.equal(isSameOrigin(fakeRequest({ Origin: origin, Host: host })), false, origin);
  }
  assert.equal(isSameOrigin(fakeRequest({ Host: host })), false, 'no Origin');
  assert.equal(isSameOrigin(fakeRequest({ Origin: 'http://127.0.0.1:3100' })), false, 'no Host');
});

// --- readForm ---

test('a good form body is read', async () => {
  const form = await readForm(fakeRequest({ 'Content-Type': FORM }, 'product=12&', 'amount=3'));
  assert.equal(form.get('product'), '12');
  assert.equal(form.get('amount'), '3');
});

test('a content type with parameters is fine', async () => {
  const form = await readForm(fakeRequest({ 'Content-Type': `${FORM}; charset=UTF-8` }, 'product=12'));
  assert.equal(form.get('product'), '12');
});

test('a body of 1025 bytes is too large (413)', async () => {
  const body = `product=${'1'.repeat(1025 - 'product='.length)}`;
  assert.equal(Buffer.byteLength(body), 1025);
  const err = await formError(readForm(fakeRequest({ 'Content-Type': FORM }, body.slice(0, 600), body.slice(600))));
  assert.equal(err.status, 413);
});

test('a body of exactly 1024 bytes is fine', async () => {
  const body = `product=${'1'.repeat(1024 - 'product='.length)}`;
  const form = await readForm(fakeRequest({ 'Content-Type': FORM }, body));
  assert.equal(form.get('product')?.length, 1016);
});

test('a declared length above the limit is too large before any read', async () => {
  const err = await formError(readForm(fakeRequest({ 'Content-Type': FORM, 'Content-Length': '2000' }, 'product=12')));
  assert.equal(err.status, 413);
});

test('a body that is not a form is a bad request (400)', async () => {
  assert.equal((await formError(readForm(fakeRequest({ 'Content-Type': 'text/plain' }, 'product=12')))).status, 400);
  assert.equal((await formError(readForm(fakeRequest({}, 'product=12')))).status, 400);
  assert.equal((await formError(readForm(fakeRequest({ 'Content-Type': 'multipart/form-data; boundary=x' }, 'x')))).status, 400);
});
