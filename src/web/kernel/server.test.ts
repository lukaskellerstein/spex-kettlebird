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
