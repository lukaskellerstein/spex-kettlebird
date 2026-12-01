// The rules for the shipped sample set (FR-021, data-model.md → "Rules for
// the shipped sample set"). These run on the real samples/ folder.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { describe, it } from 'node:test';
import { checkSamples } from '../../src/samples/check-samples.ts';
import { readSamples } from '../../src/samples/read-samples.ts';

const SAMPLES_DIR = path.resolve(import.meta.dirname, '../../samples');
const PHOTOS_DIR = path.join(SAMPLES_DIR, 'photos');

type Entry = { name: string; group: string; text?: string; stock: number; photo?: string };

const source = readSamples(SAMPLES_DIR);
const entries = source.entries as Entry[];

function countIn(group: string): number {
  return entries.filter((e) => e.group === group).length;
}

describe('shipped samples', () => {
  it('pass the sample check with no errors', () => {
    const { errors, products } = checkSamples(source.entries, source.readPhoto);
    assert.deepEqual(errors, []);
    assert.equal(products.length, entries.length);
  });

  it('have at least 2 products in each tea group', () => {
    for (const group of ['green', 'black', 'oolong', 'herbal']) {
      assert.ok(countIn(group) >= 2, `${group} has ${countIn(group)} products`);
    }
  });

  it('have at least 2 teapots and cups (FR-021)', () => {
    // That one is a teapot and one is a cup is a review check (T072).
    assert.ok(countIn('teaware') >= 2, `teaware has ${countIn('teaware')} products`);
  });

  it('give every product a photo and a short text', () => {
    for (const entry of entries) {
      assert.ok(entry.photo, `${entry.name} has no photo`);
      assert.ok(entry.text?.trim(), `${entry.name} has no text`);
    }
  });

  it('keep every photo file under 200 KB (research R7)', () => {
    for (const entry of entries) {
      const size = fs.statSync(path.join(PHOTOS_DIR, String(entry.photo))).size;
      assert.ok(size < 200 * 1024, `${entry.photo} is ${size} bytes`);
    }
  });

  it('have at least 1 product out of stock (FR-021)', () => {
    assert.ok(entries.some((e) => e.stock === 0));
  });

  it('have special characters in a name or a text', () => {
    const all = entries.map((e) => `${e.name} ${e.text ?? ''}`).join('\n');
    assert.ok(all.includes("'"), "no '");
    assert.ok(all.includes('—'), 'no —');
    assert.ok(all.includes('抹茶'), 'no 抹茶');
  });

  it('name every photo file in CREDITS.md', () => {
    const credits = fs.readFileSync(path.join(PHOTOS_DIR, 'CREDITS.md'), 'utf8');
    const files = fs.readdirSync(PHOTOS_DIR).filter((f) => f !== 'CREDITS.md');
    assert.ok(files.length > 0);
    for (const file of files) {
      assert.ok(credits.includes(file), `${file} is not in CREDITS.md`);
    }
  });
});
