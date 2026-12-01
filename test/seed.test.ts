import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, test } from 'node:test';
import { KINDS } from '../src/catalog.ts';
import { paths } from '../src/config.ts';
import { loadSeed } from '../src/seed.ts';

describe('the sample catalog in seed/catalog.json', () => {
  const items = loadSeed(paths.seed);

  test('has items of every kind', () => {
    for (const kind of KINDS) {
      assert.ok(
        items.some((it) => it.kind === kind.id),
        `no ${kind.id} item`,
      );
    }
  });

  test('has at least one item that is out of stock, to show how that looks', () => {
    assert.ok(items.some((it) => it.stock === 0));
  });

  test('every photo is a file in public/photos', () => {
    for (const it of items) {
      assert.ok(fs.statSync(path.join(paths.public, 'photos', it.photo)).isFile(), it.photo);
    }
  });
});

describe('loadSeed', () => {
  const write = (data: unknown): string => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'kettlebird-seed-'));
    const file = path.join(dir, 'catalog.json');
    fs.writeFileSync(file, JSON.stringify(data));
    return file;
  };
  const good = { kind: 'black', name: 'Assam', description: 'Malty.', priceCents: 650, stock: 4, photo: 'a.svg' };

  test('reads good items', () => {
    assert.deepEqual(loadSeed(write([good])), [good]);
  });

  test('names the item and the field that is wrong', () => {
    assert.throws(() => loadSeed(write({})), /expected a list/);
    assert.throws(() => loadSeed(write([good, { ...good, kind: 'coffee' }])), /item 2: unknown kind "coffee"/);
    assert.throws(() => loadSeed(write([{ ...good, priceCents: 6.5 }])), /"priceCents" must be a whole number/);
    assert.throws(() => loadSeed(write([{ ...good, stock: -1 }])), /"stock" must be a whole number/);
    assert.throws(() => loadSeed(write([{ ...good, name: '' }])), /"name" must be text/);
  });
});
