import assert from 'node:assert/strict';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import type { DatabaseSync } from 'node:sqlite';
import { after, describe, test } from 'node:test';
import { createApp } from '../src/app.ts';
import { formatPrice } from '../src/money.ts';
import { item, memoryStore } from './helpers.ts';

const servers: http.Server[] = [];
after(() => servers.forEach((server) => server.close()));

async function start(db: DatabaseSync, log: (message: string) => void = () => {}): Promise<string> {
  const server = http.createServer(createApp(db, { log }));
  servers.push(server);
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  return `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
}

describe('GET /', () => {
  test('shows every item with its price and stock', async () => {
    const base = await start(
      memoryStore([
        item({ name: 'Sencha', stock: 5, priceCents: 18900 }),
        item({ name: 'Dragon Well', stock: 0, priceCents: 29000 }),
        item({ kind: 'teaware', name: 'Cup', priceCents: 22000, photo: 'cup.svg' }),
      ]),
    );
    const res = await fetch(base + '/');
    assert.equal(res.status, 200);
    assert.equal(res.headers.get('content-type'), 'text/html; charset=utf-8');
    assert.match(res.headers.get('content-security-policy') ?? '', /default-src 'none'/);
    assert.equal(res.headers.get('x-content-type-options'), 'nosniff');

    const page = await res.text();
    const prices = [18900, 29000, 22000].map(formatPrice);
    for (const text of ['Sencha', 'Dragon Well', 'Cup', ...prices, 'Green tea', 'Teapots and cups']) {
      assert.ok(page.includes(text), `page has no "${text}"`);
    }
    assert.ok(!page.includes('Black tea'), 'an empty group is shown');
    assert.equal(page.match(/>Out of stock</g)?.length, 1);
    assert.equal(page.match(/>In stock</g)?.length, 2);
    assert.ok(page.includes('src="/photos/cup.svg"'));
  });

  test('escapes text from the database', async () => {
    const base = await start(memoryStore([item({ name: '<img src=x onerror=alert(1)>' })]));
    const page = await (await fetch(base + '/')).text();
    assert.ok(!page.includes('<img src=x'));
    assert.ok(page.includes('&lt;img src=x onerror=alert(1)&gt;'));
  });

  test('says so when the store is empty', async () => {
    const base = await start(memoryStore());
    assert.match(await (await fetch(base + '/')).text(), /nothing in the store yet/);
  });

  test('HEAD gives the headers and no body', async () => {
    const base = await start(memoryStore([item()]));
    const res = await fetch(base + '/', { method: 'HEAD' });
    assert.equal(res.status, 200);
    assert.equal(await res.text(), '');
  });
});

describe('other requests', () => {
  test('serves photos and the stylesheet', async () => {
    const base = await start(memoryStore());
    const photo = await fetch(base + '/photos/sencha.svg');
    assert.equal(photo.status, 200);
    assert.equal(photo.headers.get('content-type'), 'image/svg+xml');
    assert.match(await photo.text(), /^<svg /);
    const css = await fetch(base + '/styles.css');
    assert.equal(css.headers.get('content-type'), 'text/css; charset=utf-8');
  });

  test('gives 404 for unknown paths and for files outside public/', async () => {
    const base = await start(memoryStore());
    for (const urlPath of ['/nope', '/photos/nope.svg', '/%2e%2e/package.json', '/%2e%2e/src/server.ts']) {
      const res = await fetch(base + urlPath);
      assert.equal(res.status, 404, urlPath);
      assert.match(await res.text(), /Page not found/);
    }
  });

  test('gives 405 for anything but GET and HEAD', async () => {
    const base = await start(memoryStore());
    const res = await fetch(base + '/', { method: 'POST' });
    assert.equal(res.status, 405);
    assert.equal(res.headers.get('allow'), 'GET, HEAD');
  });

  test('gives 500 and logs it when the database fails', async () => {
    const db = memoryStore();
    const logs: string[] = [];
    const base = await start(db, (message) => logs.push(message));
    db.close();
    const res = await fetch(base + '/');
    assert.equal(res.status, 500);
    assert.equal(logs.length, 1);
    assert.match(logs[0] ?? '', /^GET \/ failed/);
  });
});
