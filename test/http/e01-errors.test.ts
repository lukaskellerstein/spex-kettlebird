import assert from 'node:assert/strict';
import { request } from 'node:http';
import { connect } from 'node:net';
import { afterEach, describe, test } from 'node:test';
import { respond } from '../../src/web/kernel/index.ts';
import type { TestApp } from '../harness.ts';
import { startTestApp } from '../harness.ts';

const apps: TestApp[] = [];
afterEach(async () => {
  for (const app of apps.splice(0)) await app.close();
});

async function start(): Promise<TestApp> {
  const app = await startTestApp({
    routes: (router) => {
      router.get(
        '/test/boom',
        () => {
          throw new Error('boom-secret');
        },
        { label: 'system' },
      );
      router.get(
        '/test/boom-async',
        async () => {
          await Promise.resolve();
          throw new Error('boom-secret');
        },
        { label: 'system' },
      );
      router.get('/test/missing', () => respond.notFound(), { label: 'system' });
    },
  });
  apps.push(app);
  return app;
}

// Sends the request-target exactly as given (fetch would normalise it).
function rawGet(app: TestApp, method: string, target: string): Promise<{ status: number; headers: Record<string, string | string[] | undefined>; body: string }> {
  const { hostname, port } = new URL(app.url);
  return new Promise((resolve, reject) => {
    const req = request({ host: hostname, port, method, path: target }, (res) => {
      let body = '';
      res.setEncoding('utf8');
      res.on('data', (chunk: string) => {
        body += chunk;
      });
      res.on('end', () => resolve({ status: res.statusCode ?? 0, headers: res.headers, body }));
    });
    req.on('error', reject);
    req.end();
  });
}

// Everything the server writes back for one request, read off the socket.
function rawExchange(app: TestApp, text: string): Promise<string> {
  const { hostname, port } = new URL(app.url);
  return new Promise((resolve, reject) => {
    const socket = connect(Number(port), hostname, () => socket.end(text));
    let received = '';
    socket.setEncoding('utf8');
    socket.on('data', (chunk: string) => {
      received += chunk;
    });
    socket.on('end', () => resolve(received));
    socket.on('error', reject);
  });
}

function assertShopLayout(body: string): void {
  assert.match(body, /^<!doctype html>\n<html lang="en">/);
  assert.match(body, /<header>\s*<a href="\/">Kettlebird<\/a>\s*<\/header>/);
  assert.match(body, /<main>[\s\S]*<\/main>/);
  assert.match(body, /<footer>[\s\S]*<\/footer>/);
}

describe('E01 unknown pages and failures', () => {
  test('AC 14: a path no route serves answers 404 with the not-found page in the shop layout', async () => {
    const app = await start();
    for (const target of ['/nope', '//x', '/%E0%A4%A', '/nope?x=1', '/%2F', '/test/missing']) {
      const res = await rawGet(app, 'GET', target);
      assert.equal(res.status, 404, target);
      assert.equal(res.headers['content-type'], 'text/html; charset=utf-8', target);
      assertShopLayout(res.body);
      assert.match(res.body, /<h1>Page not found<\/h1>/, target);
    }
  });

  test('AC 14: //x is a path on this store, never another host', async () => {
    const app = await start();
    const res = await rawGet(app, 'GET', '//evil.example/');
    assert.equal(res.status, 404);
    assert.doesNotMatch(res.body, /evil\.example/);
  });

  for (const [kind, path] of [
    ['sync', '/test/boom'],
    ['async', '/test/boom-async'],
  ] as const) {
    test(`AC 14: a route that throws (${kind}) answers 500 with an error id, no stack, and the log carries the id`, async () => {
      const app = await start();
      const res = await app.get(path);
      assert.equal(res.status, 500);
      assert.equal(res.headers.get('content-type'), 'text/html; charset=utf-8');
      const body = await res.text();
      assertShopLayout(body);
      const shownId = /<code>([0-9a-f]{12})<\/code>/.exec(body)?.[1];
      assert.ok(shownId, 'the page shows a 12-hex error id');
      assert.doesNotMatch(body, /boom-secret/);
      assert.doesNotMatch(body, /\bat .*\.ts:\d+/);
      assert.doesNotMatch(body, /Error:/);

      const failures = app.logs.filter((entry) => entry.msg === 'request.failed');
      assert.equal(failures.length, 1);
      const failure = failures[0];
      assert.equal(failure?.level, 'error');
      assert.equal(failure?.errorId, shownId);
      assert.equal(failure?.method, 'GET');
      assert.equal(failure?.route, path);
      assert.match(String(failure?.stack), /boom-secret/);
    });
  }

  test('AC 14: two failures get two different error ids', async () => {
    const app = await start();
    await (await app.get('/test/boom')).text();
    await (await app.get('/test/boom')).text();
    const ids = app.logs.filter((entry) => entry.msg === 'request.failed').map((entry) => entry.errorId);
    assert.equal(ids.length, 2);
    assert.notEqual(ids[0], ids[1]);
  });

  test('AC 14: the wrong method on a known path answers 405 with Allow: GET, HEAD', async () => {
    const app = await start();
    const res = await app.get('/', {
      method: 'POST',
      body: 'x=1',
      headers: { 'content-type': 'application/x-www-form-urlencoded', 'sec-fetch-site': 'same-origin' },
    });
    assert.equal(res.status, 405);
    assert.equal(res.headers.get('allow'), 'GET, HEAD');
    await res.text();
  });

  test('AC 14: HEAD / answers 200 with headers and no body', async () => {
    const app = await start();
    const reply = await rawExchange(app, `HEAD / HTTP/1.1\r\nHost: ${new URL(app.url).host}\r\nConnection: close\r\n\r\n`);
    const [head, rest] = reply.split('\r\n\r\n');
    assert.match(head ?? '', /^HTTP\/1\.1 200 OK/);
    assert.match(head ?? '', /\r\nContent-Type: text\/html; charset=utf-8/i);
    assert.match(head ?? '', /\r\nContent-Length: [1-9]\d*/i);
    assert.equal(rest, '');
  });
});
