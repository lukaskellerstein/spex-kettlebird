import assert from 'node:assert/strict';
import { connect } from 'node:net';
import type { Socket } from 'node:net';
import { describe, test } from 'node:test';
import { createTestClock, listenWithOrigin } from '../../../test/harness.ts';
import type { LogFields } from '../../lib/log.ts';
import { createLog } from '../../lib/log.ts';
import type { CreateRequestHandlerOptions, ErrorPages, Router } from './index.ts';
import { createRequestHandler, createRouter, discardLimit, html, respond } from './index.ts';

const plainPages: ErrorPages = { notFound: () => html`<p>nf</p>`, error: (id) => html`<p>${id}</p>` };

async function serve(
  pages: ErrorPages,
  routes?: (router: Router) => void,
  options: Partial<Pick<CreateRequestHandlerOptions, 'recordTiming' | 'trustProxy'>> = {},
) {
  const lines: LogFields[] = [];
  const clock = createTestClock({ frozenAt: '2026-12-01T00:00:00.000Z' });
  const log = createLog({ clock, write: (line) => lines.push(JSON.parse(line) as LogFields) });
  const router = createRouter();
  router.get('/ok', () => respond.html(html`<p>${'ünïcödé'}</p>`, { status: 201 }), { label: 'system' });
  router.get('/missing', () => respond.notFound(), { label: 'system' });
  router.get('/boom', () => {
    throw new Error('boom-secret');
  }, { label: 'system' });
  routes?.(router);
  const { origin, server } = await listenWithOrigin((publicOrigin) =>
    createRequestHandler({ router, log, clock, pages, publicOrigin, trustProxy: false, ...options }),
  );
  return { url: origin, server, lines, close: () => server.close({ graceMs: 0 }) };
}

// Everything the server sends on one connection, once it ends.
function readAll(socket: Socket): Promise<string> {
  return new Promise((resolve) => {
    let received = '';
    socket.setEncoding('latin1');
    socket.on('data', (chunk: string) => {
      received += chunk;
    });
    socket.on('close', () => resolve(received));
    socket.on('error', () => {});
  });
}

function connectRefused(port: number, host: string): Promise<boolean> {
  return new Promise((resolve) => {
    const socket = connect(port, host);
    socket.once('connect', () => {
      socket.destroy();
      resolve(false);
    });
    socket.once('error', () => resolve(true));
  });
}

// A route that reports when its request has arrived.
function signal(): { arrived: Promise<void>; arrive: () => void } {
  let arrive = (): void => {};
  const arrived = new Promise<void>((resolve) => {
    arrive = resolve;
  });
  return { arrived, arrive };
}

describe('request handler', () => {
  test('kernel: html responses carry their status, type and byte length', async () => {
    const app = await serve(plainPages);
    try {
      const res = await fetch(`${app.url}/ok`);
      assert.equal(res.status, 201);
      assert.equal(res.headers.get('content-type'), 'text/html; charset=utf-8');
      const body = await res.text();
      assert.equal(body, '<p>ünïcödé</p>');
      assert.equal(res.headers.get('content-length'), String(Buffer.byteLength(body)));
      const missing = await fetch(`${app.url}/missing`);
      assert.equal(missing.status, 404);
      assert.equal(await missing.text(), '<p>nf</p>');
    } finally {
      await app.close();
    }
  });

  test('AC 14: when the error page itself throws, the answer is a plain-text 500 with the error id', async () => {
    const app = await serve({
      notFound: () => html`<p>nf</p>`,
      error: () => {
        throw new Error('error page broke');
      },
    });
    try {
      const res = await fetch(`${app.url}/boom`);
      assert.equal(res.status, 500);
      assert.equal(res.headers.get('content-type'), 'text/plain; charset=utf-8');
      const body = await res.text();
      const failed = app.lines.find((line) => line.msg === 'request.failed');
      assert.ok(failed);
      assert.ok(body.includes(String(failed.errorId)));
      assert.doesNotMatch(body, /boom-secret|error page broke|at /);
    } finally {
      await app.close();
    }
  });

  test('AC 14: when the not-found page throws, the answer is the error page', async () => {
    const app = await serve({
      notFound: () => {
        throw new Error('not-found page broke');
      },
      error: (id) => html`<p>error ${id}</p>`,
    });
    try {
      const res = await fetch(`${app.url}/nowhere`);
      assert.equal(res.status, 500);
      assert.match(await res.text(), /^<p>error [0-9a-f]{12}<\/p>$/);
    } finally {
      await app.close();
    }
  });

  test('AC 3: listen binds only the host it is given', async () => {
    const app = await serve(plainPages);
    try {
      const res = await fetch(`${app.url}/ok`);
      assert.equal(res.status, 201);
      await res.text();
      // A wildcard (::) bind would accept this connection.
      assert.equal(await connectRefused(app.server.port, '::1'), true);
    } finally {
      await app.close();
    }
  });

  test('kernel: a request in flight when close starts still gets its answer', async () => {
    const slow = signal();
    const app = await serve(plainPages, (router) => {
      router.get(
        '/slow',
        async () => {
          slow.arrive();
          await new Promise((resolve) => setTimeout(resolve, 50));
          return respond.html(html`<p>slow</p>`);
        },
        { label: 'system' },
      );
    });
    const pending = fetch(`${app.url}/slow`);
    await slow.arrived;
    const started = performance.now();
    const closing = app.server.close({ graceMs: 1000 });
    const res = await pending;
    assert.equal(res.status, 200);
    assert.equal(await res.text(), '<p>slow</p>');
    await closing;
    // The answered connection closes then; it does not wait out the grace period.
    assert.ok(performance.now() - started < 500, 'close resolves once the answer is sent');
  });

  test('story 1.2 AC 8: a file response sends its bytes, type, byte length and extra headers; HEAD sends headers only', async () => {
    const bytes = Uint8Array.from([0, 1, 2, 0xff, 0xfe, 0x80]);
    const app = await serve(plainPages, (router) => {
      router.get(
        '/file',
        () => respond.file(bytes, { contentType: 'application/octet-stream', headers: { 'X-Test': 'yes' } }),
        { label: 'system' },
      );
    });
    try {
      const res = await fetch(`${app.url}/file`);
      assert.equal(res.status, 200);
      assert.equal(res.headers.get('content-type'), 'application/octet-stream');
      assert.equal(res.headers.get('content-length'), '6');
      assert.equal(res.headers.get('x-test'), 'yes');
      assert.equal(res.headers.get('etag'), null);
      assert.deepEqual(new Uint8Array(await res.arrayBuffer()), bytes);

      const head = await fetch(`${app.url}/file`, { method: 'HEAD' });
      assert.equal(head.status, 200);
      assert.equal(head.headers.get('content-length'), '6');
      assert.equal(head.headers.get('x-test'), 'yes');
      assert.equal((await head.arrayBuffer()).byteLength, 0);
    } finally {
      await app.close();
    }
  });

  test('story 1.2 AC 9: a file with an ETag answers 304 with no body when If-None-Match lists it', async () => {
    const app = await serve(plainPages, (router) => {
      router.get(
        '/tagged',
        () =>
          respond.file(new TextEncoder().encode('body'), {
            contentType: 'text/plain; charset=utf-8',
            etag: '"abc123"',
            headers: { 'Cache-Control': 'no-cache', 'X-Other': '1' },
          }),
        { label: 'system' },
      );
    });
    try {
      const fresh = await fetch(`${app.url}/tagged`);
      assert.equal(fresh.status, 200);
      assert.equal(fresh.headers.get('etag'), '"abc123"');
      assert.equal(await fresh.text(), 'body');

      for (const ifNoneMatch of ['"abc123"', '"x", "abc123"', 'W/"abc123"', '*']) {
        const res = await fetch(`${app.url}/tagged`, { headers: { 'If-None-Match': ifNoneMatch } });
        assert.equal(res.status, 304, ifNoneMatch);
        assert.equal(res.headers.get('etag'), '"abc123"');
        assert.equal(res.headers.get('cache-control'), 'no-cache');
        assert.equal(await res.text(), '');
      }

      const stale = await fetch(`${app.url}/tagged`, { headers: { 'If-None-Match': '"other"' } });
      assert.equal(stale.status, 200);
      assert.equal(await stale.text(), 'body');
    } finally {
      await app.close();
    }
  });

  test('kernel: close cuts a request still open after graceMs', async () => {
    const never = signal();
    const app = await serve(plainPages, (router) => {
      router.get(
        '/never',
        () => {
          never.arrive();
          return new Promise(() => {});
        },
        { label: 'system' },
      );
    });
    const pending = fetch(`${app.url}/never`);
    const outcome = pending.then(
      () => 'answered',
      () => 'failed',
    );
    await never.arrived;
    const started = performance.now();
    await app.server.close({ graceMs: 50 });
    assert.ok(performance.now() - started < 1000, 'close resolves within about 1 s');
    assert.equal(await outcome, 'failed');
  });

  test('kernel: a body no route reads is discarded, and the connection then serves the next request', async () => {
    let calls = 0;
    const app = await serve(plainPages, (router) => {
      router.post(
        '/sink',
        () => {
          calls += 1;
          return respond.text('done');
        },
        { label: 'system' },
      );
    });
    try {
      const { host, port } = new URL(app.url);
      const socket = connect(Number(port), '127.0.0.1');
      // The second request asks the server to close once it has answered.
      const replies = readAll(socket);
      const body = 'x'.repeat(1024 * 1024);
      socket.write(
        `POST /sink HTTP/1.1\r\nHost: ${host}\r\nSec-Fetch-Site: same-origin\r\nContent-Type: text/plain\r\nContent-Length: ${body.length}\r\n\r\n`,
      );
      socket.write(body);
      socket.write(`GET /ok HTTP/1.1\r\nHost: ${host}\r\nConnection: close\r\n\r\n`);
      const received = await replies;
      socket.destroy();
      assert.match(received, /^HTTP\/1\.1 200 OK\r\n/);
      assert.doesNotMatch(received.split('\r\n\r\n')[0] ?? '', /Connection: close/i, 'the first answer keeps the connection');
      assert.match(received, /\r\n\r\ndoneHTTP\/1\.1 201 Created\r\n/);
      assert.equal(calls, 1);
    } finally {
      await app.close();
    }
  });

  test('kernel: past the discard limit the connection is cut', async () => {
    const app = await serve(plainPages, (router) => {
      router.post('/sink', () => respond.text('done'), { label: 'system' });
    });
    try {
      const { host, port } = new URL(app.url);
      const socket = connect(Number(port), '127.0.0.1');
      let closed = false;
      const reply = readAll(socket).then((received) => {
        closed = true;
        return received;
      });
      socket.write(
        `POST /sink HTTP/1.1\r\nHost: ${host}\r\nSec-Fetch-Site: same-origin\r\nContent-Type: text/plain\r\nTransfer-Encoding: chunked\r\n\r\n`,
      );
      const chunk = `${(1024 * 1024).toString(16)}\r\n${'x'.repeat(1024 * 1024)}\r\n`;
      let written = 0;
      while (!closed && written < 4 * discardLimit) {
        await new Promise<void>((resolve) => {
          if (socket.write(chunk)) {
            setImmediate(resolve);
            return;
          }
          const done = (): void => {
            socket.off('drain', done);
            socket.off('close', done);
            resolve();
          };
          socket.on('drain', done);
          socket.on('close', done);
        });
        written += 1024 * 1024;
      }
      const received = await reply;
      assert.ok(closed, 'the server cut the connection');
      assert.ok(written < 4 * discardLimit, `cut after ${written} bytes`);
      assert.match(received, /^HTTP\/1\.1 200 OK\r\n[\s\S]*\r\n\r\ndone$/, 'the answer went out first');
    } finally {
      await app.close();
    }
  });

  test('kernel: a timing recorder that throws is logged by code, and the response still goes out', async () => {
    const app = await serve(plainPages, undefined, {
      recordTiming: () => {
        throw Object.assign(new Error('recorder broke: /secret/path'), { code: 'ERR_TEST' });
      },
    });
    try {
      const res = await fetch(`${app.url}/ok`);
      assert.equal(res.status, 201);
      await res.text();
      await new Promise((resolve) => setTimeout(resolve, 20));
      const failed = app.lines.find((line) => line.msg === 'timing.record_failed');
      assert.equal(failed?.code, 'ERR_TEST');
      assert.doesNotMatch(JSON.stringify(app.lines), /secret/);
      assert.equal(app.lines.filter((line) => line.msg === 'request').length, 1);
    } finally {
      await app.close();
    }
  });

  test('kernel: the handler refuses a public origin that is not an origin', () => {
    const log = createLog({ clock: createTestClock(), write: () => {} });
    for (const publicOrigin of ['https://shop.example/', 'https://shop.example/x', 'not a url']) {
      assert.throws(
        () => createRequestHandler({ router: createRouter(), log, clock: createTestClock(), pages: plainPages, publicOrigin, trustProxy: false }),
        Error,
        publicOrigin,
      );
    }
  });

  test('kernel: a redirect goes to a path on this store or an absolute http(s) URL, nowhere else', () => {
    for (const location of ['/', '/basket?added=1', '/order/KB-ABCD1234', 'https://checkout.stripe.com/c/pay/cs_test_1', 'http://localhost:3000/']) {
      assert.deepEqual(respond.redirect(location), { kind: 'redirect', location, cookies: [] }, location);
    }
    for (const location of ['', '//evil.example/', '/\\evil.example', 'basket', 'javascript:alert(1)', 'ftp://x.example/', '/a b', '/a\r\nSet-Cookie: x=1']) {
      assert.throws(() => respond.redirect(location), TypeError, JSON.stringify(location));
    }
  });
});
