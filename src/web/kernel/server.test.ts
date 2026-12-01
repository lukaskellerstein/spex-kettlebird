import assert from 'node:assert/strict';
import { connect } from 'node:net';
import { describe, test } from 'node:test';
import type { LogFields } from '../../lib/log.ts';
import { createLog } from '../../lib/log.ts';
import type { ErrorPages, Router } from './index.ts';
import { createRequestHandler, createRouter, html, listen, respond } from './index.ts';

const plainPages: ErrorPages = { notFound: () => html`<p>nf</p>`, error: (id) => html`<p>${id}</p>` };

async function serve(pages: ErrorPages, routes?: (router: Router) => void) {
  const lines: LogFields[] = [];
  const log = createLog({
    clock: { now: () => new Date('2026-12-01T00:00:00.000Z') },
    write: (line) => lines.push(JSON.parse(line) as LogFields),
  });
  const router = createRouter();
  router.get('/ok', () => respond.html(html`<p>${'ünïcödé'}</p>`, { status: 201 }), { label: 'system' });
  router.get('/missing', () => respond.notFound(), { label: 'system' });
  router.get('/boom', () => {
    throw new Error('boom-secret');
  }, { label: 'system' });
  routes?.(router);
  const server = await listen(createRequestHandler({ router, log, pages }), { host: '127.0.0.1', port: 0 });
  return { url: `http://127.0.0.1:${server.port}`, server, lines, close: () => server.close({ graceMs: 0 }) };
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
});
