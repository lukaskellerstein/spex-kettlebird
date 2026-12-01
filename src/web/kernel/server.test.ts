import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import type { LogFields } from '../../lib/log.ts';
import { createLog } from '../../lib/log.ts';
import type { ErrorPages } from './index.ts';
import { createRequestHandler, createRouter, html, listen, respond } from './index.ts';

async function serve(pages: ErrorPages) {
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
  const server = await listen(createRequestHandler({ router, log, pages }), { host: '127.0.0.1', port: 0 });
  return { url: `http://127.0.0.1:${server.port}`, lines, close: () => server.close({ graceMs: 0 }) };
}

describe('request handler', () => {
  test('AC 14: html responses carry their status, type and byte length', async () => {
    const app = await serve({ notFound: () => html`<p>nf</p>`, error: (id) => html`<p>${id}</p>` });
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
});
