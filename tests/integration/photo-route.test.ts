import assert from 'node:assert/strict';
import fs from 'node:fs';
import { after, before, describe, it } from 'node:test';
import type { Hono } from 'hono';
import type { CatalogStore } from '../../src/db/catalog-store.ts';
import { createApp } from '../../src/web/app.ts';
import { openTempStore, sample, TINY_JPEG, TINY_PNG, TINY_WEBP } from '../fixtures/sample-sets.ts';

const PLACEHOLDER = new Uint8Array(
  fs.readFileSync(new URL('../../public/placeholder.svg', import.meta.url)),
);

async function bytesOf(res: Response): Promise<Uint8Array> {
  return new Uint8Array(await res.arrayBuffer());
}

function assertPlaceholder(res: Response, bytes: Uint8Array): void {
  assert.equal(res.status, 200);
  assert.equal(res.headers.get('Content-Type'), 'image/svg+xml');
  assert.equal(res.headers.get('Cache-Control'), 'no-store');
  assert.deepEqual(bytes, PLACEHOLDER);
}

describe('GET /photos/{productId} (contracts/http-routes.md)', () => {
  let temp: Awaited<ReturnType<typeof openTempStore>>;
  let app: Hono;
  before(async () => {
    temp = await openTempStore(
      [
        sample({ name: 'Png tea', photo: 'a.png' }),
        sample({ name: 'Jpeg tea', photo: 'b.jpg' }),
        sample({ name: 'Webp tea', photo: 'c.webp' }),
        sample({ name: 'No photo tea' }),
      ],
      { 'a.png': TINY_PNG, 'b.jpg': TINY_JPEG, 'c.webp': TINY_WEBP },
    );
    app = temp.app;
  });
  after(() => temp.cleanup());
  const idOf = (name: string): number => {
    const product = temp.store.listProducts().find((p) => p.name === name);
    assert.ok(product, name);
    return product.id;
  };

  for (const [name, type, bytes] of [
    ['Png tea', 'image/png', TINY_PNG],
    ['Jpeg tea', 'image/jpeg', TINY_JPEG],
    ['Webp tea', 'image/webp', TINY_WEBP],
  ] as const) {
    it(`gives the stored photo: ${type}`, async () => {
      const res = await app.request(`/photos/${idOf(name)}`);
      assert.equal(res.status, 200);
      assert.equal(res.headers.get('Content-Type'), type);
      assert.equal(res.headers.get('Cache-Control'), 'public, max-age=300');
      assert.deepEqual(await bytesOf(res), bytes);
    });
  }

  it('gives the placeholder for a product with no photo', async () => {
    const res = await app.request(`/photos/${idOf('No photo tea')}`);
    assertPlaceholder(res, await bytesOf(res));
  });

  for (const id of ['999999', 'abc', '0', '01', '-1']) {
    it(`gives the placeholder for the id "${id}"`, async () => {
      const res = await app.request(`/photos/${id}`);
      assertPlaceholder(res, await bytesOf(res));
    });
  }

  it('HEAD gives 200 and no body', async () => {
    const res = await app.request(`/photos/${idOf('Png tea')}`, { method: 'HEAD' });
    assert.equal(res.status, 200);
    assert.equal((await bytesOf(res)).length, 0);
  });

  it('the static placeholder is served too', async () => {
    const res = await app.request('/static/placeholder.svg');
    assert.equal(res.status, 200);
    assert.match(res.headers.get('Content-Type') ?? '', /^image\/svg\+xml/);
    assert.equal(res.headers.get('Cache-Control'), 'public, max-age=300');
  });
});

describe('GET /photos/{productId} with a read error', () => {
  it('gives the placeholder and logs the error', async (t) => {
    const errors: unknown[] = [];
    t.mock.method(console, 'error', (...args: unknown[]) => {
      errors.push(...args);
    });
    const failing: CatalogStore = {
      listProducts: () => [],
      getPhoto() {
        throw new Error('SQLITE_IOERR: disk I/O error');
      },
    };
    const res = await createApp({ store: failing }).request('/photos/1');
    assertPlaceholder(res, await bytesOf(res));
    assert.ok(errors.some((e) => e instanceof Error && e.message.includes('SQLITE_IOERR')));
  });
});
