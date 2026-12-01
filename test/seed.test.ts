import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { openDb } from '../src/db.ts';
import { addProduct, countProducts, KINDS, storePhoto, storeProducts } from '../src/products.ts';
import { seedProducts, SeedRefusedError } from '../src/seed-data.ts';
import { t } from '../src/texts.ts';
import { freshDataFile, serve } from './helpers.ts';

const root = fileURLToPath(new URL('..', import.meta.url));

test('on an empty data file, the seed adds products in all five kinds, each with a photo', () => {
  const db = openDb(':memory:');
  const added = seedProducts(db);

  const products = storeProducts(db);
  assert.equal(added, products.length);
  assert.deepEqual([...new Set(products.map((p) => p.kind))], [...KINDS]);
  for (const p of products) {
    assert.ok(p.hasPhoto, `${p.name} has a photo`);
    assert.match(storePhoto(db, p.id)?.type ?? '', /^image\//);
  }
  assert.ok(products.some((p) => p.stock === 0), 'one sample shows "Vyprodáno"');
});

test('on a data file that has products, the seed stops and changes nothing', () => {
  const db = openDb(':memory:');
  addProduct(db, { name: 'Skrytý čaj', kind: 'green', description: '', price: 100, stock: 1, hidden: true });

  assert.throws(() => seedProducts(db), SeedRefusedError);
  assert.equal(countProducts(db), 1);
});

test('after the seed, the store page shows all five groups', async (ctx) => {
  const db = openDb(':memory:');
  seedProducts(db);
  const app = await serve(db);
  ctx.after(app.close);

  const html = await (await fetch(`${app.url}/`)).text();
  const groups = [...html.matchAll(/<h2>([^<]*)<\/h2>/g)].map((m) => m[1]);
  assert.deepEqual(groups, KINDS.map((k) => t.kinds[k]));
});

test('npm run seed fills a new data file, and refuses a second time', () => {
  const pkg = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8'));
  assert.equal(pkg.scripts.seed, 'node src/seed.ts');

  const file = freshDataFile();
  // A clean environment: no real keys reach the command.
  const env = { PATH: process.env.PATH ?? '', KETTLEBIRD_DATA: file };
  const first = spawnSync(process.execPath, ['src/seed.ts'], { cwd: root, env, encoding: 'utf8' });
  assert.equal(first.status, 0, first.stderr);

  const db = openDb(file);
  const count = countProducts(db);
  db.close();
  assert.ok(count > 0);
  assert.ok(first.stdout.includes(t.seedDone(count, file)));

  const second = spawnSync(process.execPath, ['src/seed.ts'], { cwd: root, env, encoding: 'utf8' });
  assert.equal(second.status, 1);
  assert.ok(second.stderr.includes(t.seedRefused(file)));

  const again = openDb(file);
  assert.equal(countProducts(again), count);
  again.close();
});
