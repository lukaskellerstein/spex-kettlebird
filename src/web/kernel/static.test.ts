import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { request } from 'node:http';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, describe, test } from 'node:test';
import { createTestClock, listenWithOrigin } from '../../../test/harness.ts';
import { createLog } from '../../lib/log.ts';
import { createRequestHandler, createRouter, html, registerStaticFiles } from './index.ts';

const cleanups: (() => Promise<void> | void)[] = [];
afterEach(async () => {
  for (const cleanup of cleanups.splice(0).reverse()) await cleanup();
});

// A `static` folder holding `files`, inside a temp folder of its own.
function staticDir(files: Record<string, string>): string {
  const root = mkdtempSync(path.join(tmpdir(), 'kettlebird-static-'));
  cleanups.push(() => rmSync(root, { recursive: true, force: true }));
  const dir = path.join(root, 'static');
  mkdirSync(dir);
  for (const [name, content] of Object.entries(files)) writeFileSync(path.join(dir, name), content);
  return dir;
}

async function serveStatic(dir: string): Promise<string> {
  const router = createRouter();
  registerStaticFiles(router, { dir });
  const clock = createTestClock({ frozenAt: new Date(0) });
  const log = createLog({ clock, write: () => {} });
  const { origin, server } = await listenWithOrigin((publicOrigin) =>
    createRequestHandler({
      router,
      log,
      clock,
      pages: { notFound: () => html`<p>nf</p>`, error: (id) => html`<p>${id}</p>` },
      publicOrigin,
      trustProxy: false,
    }),
  );
  cleanups.push(() => server.close({ graceMs: 0 }));
  return origin;
}

// Sends the request-target exactly as given (fetch would normalise `..`).
function rawStatus(url: string, target: string): Promise<number> {
  const { hostname, port } = new URL(url);
  return new Promise((resolve, reject) => {
    const req = request({ host: hostname, port, path: target }, (res) => {
      res.resume();
      res.on('end', () => resolve(res.statusCode ?? 0));
    });
    req.on('error', reject);
    req.end();
  });
}

const css = 'body { color: #222; }\n';
const cssEtag = `"${createHash('sha256').update(css).digest('hex').slice(0, 16)}"`;

describe('static files', () => {
  test('story 1.2 AC 9: a stylesheet answers 200 with its type, ETag, no-cache and nosniff', async () => {
    const url = await serveStatic(staticDir({ 'shop.css': css, 'admin-photo.js': 'export {};\n' }));
    const res = await fetch(`${url}/static/shop.css`);
    assert.equal(res.status, 200);
    assert.equal(res.headers.get('content-type'), 'text/css; charset=utf-8');
    assert.equal(res.headers.get('etag'), cssEtag);
    assert.equal(res.headers.get('cache-control'), 'no-cache');
    assert.equal(res.headers.get('x-content-type-options'), 'nosniff');
    assert.equal(res.headers.get('content-length'), String(Buffer.byteLength(css)));
    assert.equal(await res.text(), css);

    const script = await fetch(`${url}/static/admin-photo.js`);
    assert.equal(script.headers.get('content-type'), 'text/javascript; charset=utf-8');
    assert.equal(await script.text(), 'export {};\n');
  });

  test('story 1.2 AC 9: a matching If-None-Match answers 304 with no body', async () => {
    const url = await serveStatic(staticDir({ 'shop.css': css }));
    const res = await fetch(`${url}/static/shop.css`, { headers: { 'If-None-Match': cssEtag } });
    assert.equal(res.status, 304);
    assert.equal(res.headers.get('etag'), cssEtag);
    assert.equal(res.headers.get('cache-control'), 'no-cache');
    assert.equal(await res.text(), '');
  });

  test('story 1.2 AC 9: unknown names, traversal and the bare folder answer 404', async () => {
    const dir = staticDir({ 'shop.css': css, '.secret.css': 'x' });
    // A file next to the static folder, which traversal would reach.
    writeFileSync(path.join(path.dirname(dir), 'app.ts'), '// outside');
    const url = await serveStatic(dir);
    for (const target of [
      '/static/nope.css',
      '/static/..%2Fapp.ts',
      '/static/../app.ts',
      '/static/%2E%2E/app.ts',
      '/static/',
      '/static',
      '/static/.secret.css',
      '/static/SHOP.css',
      '/static/shop.css/x',
    ]) {
      assert.equal(await rawStatus(url, target), 404, target);
    }
  });

  test('story 1.2 AC 9: files are read once at startup; requests never touch the disk', async () => {
    const dir = staticDir({ 'shop.css': css });
    const url = await serveStatic(dir);
    rmSync(path.join(dir, 'shop.css'));
    writeFileSync(path.join(dir, 'late.css'), 'x');
    const res = await fetch(`${url}/static/shop.css`);
    assert.equal(res.status, 200);
    assert.equal(await res.text(), css);
    assert.equal((await fetch(`${url}/static/late.css`)).status, 404);
  });

  test('story 1.2 AC 9: dotfiles are skipped at startup', () => {
    const router = createRouter();
    assert.doesNotThrow(() => registerStaticFiles(router, { dir: staticDir({ '.DS_Store': 'x', 'shop.css': css }) }));
  });

  for (const name of ['Shop.css', 'shop.txt', 'shop.css.map', '-shop.css', 'shop_main.css', 'photo.png', 'shop']) {
    test(`story 1.2 AC 9: startup refuses the static file name ${name}`, () => {
      // Alone in its folder: on a case-insensitive disk Shop.css would replace shop.css.
      const dir = staticDir({ [name]: 'x' });
      assert.throws(() => registerStaticFiles(createRouter(), { dir }), new RegExp(name.replace(/\./g, '\\.')));
    });
  }

  test('story 1.2 AC 9: startup refuses a folder inside the static folder', () => {
    const dir = staticDir({ 'shop.css': css });
    mkdirSync(path.join(dir, 'fonts.css'));
    assert.throws(() => registerStaticFiles(createRouter(), { dir }), /fonts\.css/);
  });
});
