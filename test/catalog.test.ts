import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { existsSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { createServer, type Server } from 'node:http';
import { request } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import type { DatabaseSync } from 'node:sqlite';
import { after, before, describe, test } from 'node:test';
import { KINDS, formatPrice, isInStock, listGroups } from '../src/catalog.ts';
import { DEFAULT_SEED_PATH, openDb, seedIfEmpty, type SeedProduct } from '../src/db.ts';
import { escapeHtml, renderCatalogPage } from '../src/render.ts';
import { IMAGES_DIR, createApp, resolveImagePath } from '../src/server.ts';

const ROOT = resolve(import.meta.dirname, '..');
const tmp = mkdtempSync(join(tmpdir(), 'kettlebird-test-'));
after(() => rmSync(tmp, { recursive: true, force: true }));

let seedCounter = 0;
function dbWith(products: SeedProduct[]): DatabaseSync {
  const seedPath = join(tmp, `seed-${seedCounter++}.json`);
  writeFileSync(seedPath, JSON.stringify(products));
  return openDb({ path: ':memory:', seedPath });
}

function product(overrides: Partial<SeedProduct>): SeedProduct {
  return {
    kind: 'green',
    name: 'Test tea',
    description: 'A tea for tests.',
    image: 'sencha.svg',
    price_halere: 10000,
    stock: 5,
    ...overrides,
  };
}

/** Replaces the no-break spaces Intl uses with plain spaces. */
const plain = (s: string): string => s.replace(/[  ]/g, ' ');

describe('formatPrice', () => {
  test('whole crowns have no decimals', () => {
    assert.equal(plain(formatPrice(45000)), '450 Kč');
  });
  test('uses Czech thousands grouping', () => {
    assert.equal(plain(formatPrice(129000)), '1 290 Kč');
  });
  test('shows haléře when the price is not whole', () => {
    assert.equal(plain(formatPrice(34950)), '349,50 Kč');
  });
  test('rejects non-integer haléře', () => {
    assert.throws(() => formatPrice(10.5), TypeError);
  });
});

describe('listGroups', () => {
  test('returns groups in fixed order regardless of insert order', () => {
    const db = dbWith([
      product({ kind: 'teaware', name: 'Pot' }),
      product({ kind: 'herbal', name: 'Mint' }),
      product({ kind: 'oolong', name: 'Oolong' }),
      product({ kind: 'black', name: 'Assam' }),
      product({ kind: 'green', name: 'Sencha' }),
    ]);
    const groups = listGroups(db);
    assert.deepEqual(
      groups.map((g) => g.label),
      ['Green', 'Black', 'Oolong', 'Herbal', 'Teapots and cups'],
    );
    assert.deepEqual(
      groups.map((g) => g.kind),
      KINDS.map((k) => k.kind),
    );
  });

  test('hides a group with no products', () => {
    const db = dbWith([product({ kind: 'green' }), product({ kind: 'black' })]);
    const groups = listGroups(db);
    assert.deepEqual(
      groups.map((g) => g.kind),
      ['green', 'black'],
    );
    const html = renderCatalogPage(groups);
    assert.doesNotMatch(html, /Oolong/);
  });

  test('keeps an out-of-stock product in its group', () => {
    const db = dbWith([product({ kind: 'oolong', name: 'Sold out', stock: 0 })]);
    const [group] = listGroups(db);
    assert.equal(group?.kind, 'oolong');
    assert.equal(group?.products[0]?.name, 'Sold out');
    assert.equal(group?.products[0]?.stock, 0);
  });

  test('database rejects an unknown kind', () => {
    assert.throws(() => dbWith([product({ kind: 'coffee' as SeedProduct['kind'] })]));
  });
});

describe('stock flag', () => {
  test('stock 0 is out of stock, stock > 0 is in stock', () => {
    assert.equal(isInStock({ stock: 0 }), false);
    assert.equal(isInStock({ stock: 12 }), true);
  });

  test('page shows "Out of stock" / "In stock" and never the count', () => {
    const db = dbWith([
      product({ name: 'Plenty', stock: 12 }),
      product({ name: 'None', stock: 0, price_halere: 99900 }),
    ]);
    const html = renderCatalogPage(listGroups(db));
    assert.match(html, /In stock/);
    assert.match(html, /Out of stock/);
    assert.doesNotMatch(html, />\s*12\s*</);
  });
});

describe('escaping', () => {
  test('escapeHtml escapes all special characters', () => {
    assert.equal(escapeHtml(`<a href="x">'&'</a>`), '&lt;a href=&quot;x&quot;&gt;&#39;&amp;&#39;&lt;/a&gt;');
  });

  test('product name and text with <script> are shown as text', () => {
    const db = dbWith([
      product({
        name: '<script>alert(1)</script>',
        description: '<img src=x onerror=alert(2)>',
        image: '"><script>alert(3)</script>.svg',
      }),
    ]);
    const html = renderCatalogPage(listGroups(db));
    assert.doesNotMatch(html, /<script>/);
    assert.doesNotMatch(html, /<img src=x/);
    assert.match(html, /&lt;script&gt;alert\(1\)&lt;\/script&gt;/);
  });
});

describe('seed', () => {
  test('first start creates the file and seeds; restart does not seed again', () => {
    const dir = join(tmp, 'restart', 'data');
    const path = join(dir, 'kettlebird.db');

    const first = openDb({ path });
    const seeded = first.prepare('SELECT COUNT(*) AS n FROM products').get() as { n: number };
    assert.ok(seeded.n >= 10, 'seed file has about 12 products');
    first.prepare('UPDATE products SET stock = 99 WHERE id = 1').run();
    first.close();

    const second = openDb({ path });
    const again = second.prepare('SELECT COUNT(*) AS n FROM products').get() as { n: number };
    assert.equal(again.n, seeded.n, 'no product is doubled');
    const changed = second.prepare('SELECT stock FROM products WHERE id = 1').get() as { stock: number };
    assert.equal(changed.stock, 99, 'existing data is not overwritten');
    assert.equal(seedIfEmpty(second), 0);
    second.close();
  });

  test('shipped seed covers all five groups and has an out-of-stock product', () => {
    const db = openDb({ path: ':memory:', seedPath: DEFAULT_SEED_PATH });
    const groups = listGroups(db);
    assert.deepEqual(
      groups.map((g) => g.label),
      ['Green', 'Black', 'Oolong', 'Herbal', 'Teapots and cups'],
    );
    const all = groups.flatMap((g) => g.products);
    assert.ok(all.some((p) => p.stock === 0));
    for (const p of all) {
      const imagePath = resolveImagePath(p.image);
      assert.ok(imagePath, `image ${p.image} resolves`);
      assert.ok(existsSync(imagePath), `image ${p.image} exists`);
      assert.ok(Number.isInteger(p.priceHalere) && p.priceHalere > 0);
    }
    db.close();
  });
});

describe('resolveImagePath', () => {
  test('accepts a plain file name inside the images folder', () => {
    assert.equal(resolveImagePath('sencha.svg'), join(IMAGES_DIR, 'sencha.svg'));
  });
  test('blocks path escapes', () => {
    assert.equal(resolveImagePath('../../data/kettlebird.db'), null);
    assert.equal(resolveImagePath('..%2F..%2Fdata%2Fkettlebird.db'), null);
    assert.equal(resolveImagePath('%2e%2e%2f%2e%2e%2fpackage.json'), null);
    assert.equal(resolveImagePath('..%2F..%2Fsrc%2Fevil.svg'), null);
    assert.equal(resolveImagePath('/etc/passwd.svg'), null);
    assert.equal(resolveImagePath('%E0%A4%A'), null);
    assert.equal(resolveImagePath('x%00.svg'), null);
  });
});

describe('HTTP server', () => {
  let server: Server;
  let base: string;

  before(async () => {
    const db = openDb({ path: ':memory:' });
    server = createServer(createApp(db));
    await new Promise<void>((done) => server.listen(0, '127.0.0.1', done));
    base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  });
  after(() => new Promise<void>((done) => server.close(() => done())));

  /** Sends the path as-is (fetch would normalise `..`). */
  function rawGet(path: string): Promise<{ status: number; type: string; body: string }> {
    return new Promise((done, fail) => {
      const { hostname, port } = new URL(base);
      const req = request({ hostname, port, path, method: 'GET' }, (res) => {
        let body = '';
        res.setEncoding('utf8');
        res.on('data', (c: string) => (body += c));
        res.on('end', () => done({ status: res.statusCode ?? 0, type: String(res.headers['content-type']), body }));
      });
      req.on('error', fail);
      req.end();
    });
  }

  test('GET / shows the catalog', async () => {
    const res = await rawGet('/');
    assert.equal(res.status, 200);
    assert.match(res.type, /text\/html/);
    assert.match(res.body, /Teapots and cups/);
  });

  test('GET /images/<file> serves an SVG', async () => {
    const res = await rawGet('/images/sencha.svg');
    assert.equal(res.status, 200);
    assert.equal(res.type, 'image/svg+xml');
  });

  test('unknown path is a 404 page', async () => {
    const res = await rawGet('/nope');
    assert.equal(res.status, 404);
    assert.match(res.body, /Page not found/);
  });

  test('missing image is a 404', async () => {
    assert.equal((await rawGet('/images/missing.svg')).status, 404);
  });

  test('path escape is a 404 and the file is not served', async () => {
    for (const path of [
      '/images/../data/kettlebird.db',
      '/images/..%2F..%2Fdata%2Fkettlebird.db',
      '/images/%2e%2e/%2e%2e/package.json',
      '/images/..%2F..%2Fpackage.json',
    ]) {
      const res = await rawGet(path);
      assert.equal(res.status, 404, path);
      assert.doesNotMatch(res.body, /SQLite format|"devDependencies"/, path);
    }
  });

  test('server keeps working after bad requests', async () => {
    assert.equal((await rawGet('/images/%E0%A4%A')).status, 404);
    assert.equal((await rawGet('/')).status, 200);
  });
});

describe('port busy', () => {
  test('prints a clear message naming the port and exits with code 1', async () => {
    const blocker = createServer();
    await new Promise<void>((done) => blocker.listen(0, '127.0.0.1', done));
    const port = (blocker.address() as AddressInfo).port;
    try {
      const child = spawn(process.execPath, [join(ROOT, 'src', 'server.ts')], {
        env: { ...process.env, PORT: String(port), DB_PATH: join(tmp, 'busy', 'kettlebird.db') },
        stdio: ['ignore', 'pipe', 'pipe'],
      });
      let stderr = '';
      child.stderr.setEncoding('utf8');
      child.stderr.on('data', (c: string) => (stderr += c));
      const code = await new Promise<number | null>((done) => child.on('exit', done));
      assert.equal(code, 1);
      assert.match(stderr, new RegExp(`Port ${port} is already in use`));
      assert.match(stderr, new RegExp(`PORT=${port + 1} npm start`));
    } finally {
      await new Promise<void>((done) => blocker.close(() => done()));
    }
  });
});
