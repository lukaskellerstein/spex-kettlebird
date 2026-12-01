// Test helper for the basket routes (002 contracts/http-routes.md).
import assert from 'node:assert/strict';
import type { CatalogStore } from '../../src/db/catalog-store.ts';
import type { createApp } from '../../src/web/app.ts';
import { sample } from './sample-sets.ts';

type App = ReturnType<typeof createApp>;

export type Line = { id: number; amount: number; name: string };

/** The 5 products of research B12, with the shipped prices and stock. */
export const basketSamples = [
  sample({ name: 'Sencha', group: 'green', priceCzk: 189, stock: 12 }),
  sample({ name: 'Gyokuro', group: 'green', priceCzk: 1290, stock: 0 }),
  sample({ name: 'Cast-iron teapot', group: 'teaware', priceCzk: 1290, stock: 3 }),
  sample({ name: 'Yixing clay teapot', group: 'teaware', priceCzk: 12490, stock: 1 }),
  sample({ name: 'Porcelain cup', group: 'teaware', priceCzk: 249, stock: 0 }),
];

/** POST with a JSON body. A string body goes as it is. */
export function postJson(
  app: App,
  path: string,
  body: unknown,
  headers: Record<string, string> = {},
): Response | Promise<Response> {
  return app.request(path, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...headers },
    body: typeof body === 'string' ? body : JSON.stringify(body),
  });
}

/** The headers of every JSON answer: JSON, never cached, no cookie. */
export function checkJsonHeaders(res: Response): void {
  assert.match(res.headers.get('Content-Type') ?? '', /^application\/json/);
  assert.equal(res.headers.get('Cache-Control'), 'no-store');
  assert.equal(res.headers.get('Set-Cookie'), null);
}

/** A store that cannot read its data. */
export const failingStore: CatalogStore = {
  listProducts() {
    throw new Error('SQLITE_IOERR: disk I/O error at /secret/path');
  },
  getPhoto: () => undefined,
};
