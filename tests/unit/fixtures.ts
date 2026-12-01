// Shared test data for the basket tests. Not a test file itself: the unit
// test glob only picks up *.test.ts.

import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { DatabaseSync } from 'node:sqlite';
import type { Hono } from 'hono';
import { createApp } from '../../src/app.ts';
import type { ProductsBySlug } from '../../src/basket.ts';
import type { AppEnv } from '../../src/basket-routes.ts';
import { insertProducts } from '../../src/catalog.ts';
import type { NewProduct, Product } from '../../src/catalog.ts';
import { migrate, openDatabase } from '../../src/db.ts';

export const NBSP = ' ';

export function sencha(o: Partial<Product> = {}): Product {
  return {
    id: 1,
    slug: 'sencha-kagoshima',
    kind: 'green',
    name: 'Sencha Kagoshima',
    description: 'Svěží a travnatá, z jihu Japonska.',
    priceHalere: 22000,
    packGrams: 100,
    stock: 12,
    ...o,
  };
}

export function gyokuro(o: Partial<Product> = {}): Product {
  return {
    id: 2,
    slug: 'gyokuro',
    kind: 'green',
    name: 'Gyokuro',
    description: 'Sladká, stíněná před sklizní.',
    priceHalere: 39000,
    packGrams: 50,
    stock: 0,
    ...o,
  };
}

export function konvice(o: Partial<Product> = {}): Product {
  return {
    id: 3,
    slug: 'litinova-konvice',
    kind: 'teaware',
    name: 'Litinová konvice 0,8 l',
    description: 'Drží teplo.',
    priceHalere: 129000,
    packGrams: null,
    stock: 3,
    ...o,
  };
}

export function bySlug(...products: Product[]): ProductsBySlug {
  return new Map(products.map((p) => [p.slug, p]));
}

export function asNew(p: Product): NewProduct {
  const { id: _id, ...rest } = p;
  return rest;
}

// The app on a new in-memory database, as the unit tests use it.
export function newApp(products: NewProduct[]): { app: Hono<AppEnv>; db: DatabaseSync } {
  const db = openDatabase(':memory:');
  migrate(db);
  insertProducts(db, products);
  const photosDir = mkdtempSync(join(tmpdir(), 'kettlebird-photos-'));
  return { app: createApp({ db, photosDir, publicDir: 'public' }), db };
}

// A form post as a browser sends it from the store's own page. Pass
// `origin: null` to send no Origin header at all.
export async function postForm(
  app: Hono<AppEnv>,
  path: string,
  form: Record<string, string>,
  opts: { cookie?: string; origin?: string | null } = {},
): Promise<Response> {
  const headers: Record<string, string> = { 'content-type': 'application/x-www-form-urlencoded' };
  const origin = opts.origin === undefined ? 'http://localhost' : opts.origin;
  if (origin !== null) headers.origin = origin;
  if (opts.cookie !== undefined) headers.cookie = opts.cookie;
  return app.request(path, { method: 'POST', headers, body: new URLSearchParams(form).toString() });
}

export function basketCookies(res: Response): string[] {
  return res.headers.getSetCookie().filter((line) => line.startsWith('basket='));
}

export function cookieHeader(value: string): string {
  return `basket=${encodeURIComponent(value)}`;
}
