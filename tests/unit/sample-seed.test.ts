// The sample seed in seed/ (what the owners see on the first start), and the
// safety of every SVG the store serves from the repo.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { readSeed } from '../../src/seed.ts';
import { REPO, SAMPLE_SEED } from '../helpers.ts';

const KINDS = ['green', 'black', 'oolong', 'herbal', 'teaware'];

test('the sample seed reads with no error, in Czech crowns', () => {
  const seed = readSeed(SAMPLE_SEED, KINDS);
  assert.deepEqual(seed.store, { currency: 'CZK', locale: 'cs-CZ' });
});

test('the sample seed has what the catalog needs to show', () => {
  const { products } = readSeed(SAMPLE_SEED, KINDS);
  for (const kind of KINDS) {
    const n = products.filter((p) => p.kind === kind).length;
    assert.ok(n >= 2, `kind ${kind} has ${n} products, needs at least 2`);
  }
  assert.ok(products.filter((p) => p.stock === 0).length >= 2, 'at least 2 products out of stock');
  const sencha = products.find((p) => p.name === 'Sencha');
  assert.equal(sencha?.kind, 'green');
  assert.ok((sencha?.stock ?? 0) > 0, 'Sencha is in stock');
  assert.ok(products.some((p) => p.priceMinor >= 100000), 'at least one price of 1000 Kč or more');
  for (const p of products) {
    assert.ok(p.photo, `${p.name} has a photo`);
    assert.ok(p.text.length >= 20, `${p.name} has a real text`);
  }
});

// Every SVG that the store serves: the sample photos, the test photos, and the
// placeholder. None may run a script or load anything from another host.
function svgFiles(): string[] {
  const dirs = [path.join(SAMPLE_SEED, 'photos'), path.join(REPO, 'tests', 'fixtures', 'seed', 'photos')];
  const files = dirs.flatMap((dir) =>
    fs.readdirSync(dir).filter((f) => f.endsWith('.svg')).map((f) => path.join(dir, f)),
  );
  const placeholder = path.join(REPO, 'public', 'placeholder.svg');
  assert.ok(fs.existsSync(placeholder), 'public/placeholder.svg exists');
  files.push(placeholder);
  return files;
}

test('every SVG is small, and has no script and no outside reference', () => {
  const files = svgFiles();
  assert.ok(files.length >= 15);
  for (const file of files) {
    const name = path.relative(REPO, file);
    const size = fs.statSync(file).size;
    assert.ok(size < 20 * 1024, `${name} is ${size} bytes, must be under 20 KB`);
    const text = fs.readFileSync(file, 'utf8');
    assert.ok(text.startsWith('<svg xmlns="http://www.w3.org/2000/svg"'), `${name} is an SVG`);
    assert.doesNotMatch(text, /<script/i, `${name} has a script`);
    assert.doesNotMatch(text, /href\s*=\s*["']?\s*(https?:|\/\/|data:|javascript:)/i, `${name} links outside`);
    assert.doesNotMatch(text, /\son[a-z]+\s*=/i, `${name} has an event handler`);
    assert.doesNotMatch(text, /url\(\s*["']?\s*(https?:|\/\/)/i, `${name} loads a url`);
    assert.doesNotMatch(text, /<(foreignObject|image|use|iframe|object|embed)\b/i, `${name} pulls in other content`);
  }
});
