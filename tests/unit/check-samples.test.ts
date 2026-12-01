import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { checkSamples } from '../../src/samples/check-samples.ts';
import { sample, TINY_JPEG, TINY_PNG, TINY_WEBP } from '../fixtures/sample-sets.ts';

/** A readPhoto that knows only the given files. */
function photos(files: Record<string, Uint8Array> = {}) {
  return (fileName: string): Uint8Array | undefined => files[fileName];
}

/** The errors for one product. */
function errorsFor(entry: unknown, files: Record<string, Uint8Array> = {}): string[] {
  return checkSamples([entry], photos(files)).errors;
}

describe('checkSamples (FR-023)', () => {
  it('no name, or an empty name', () => {
    assert.deepEqual(errorsFor(sample({ name: undefined })), ['Sample product 1 has no name.']);
    assert.deepEqual(errorsFor(sample({ name: '  ' })), ['Sample product 1 has no name.']);
  });

  it('no price', () => {
    assert.deepEqual(errorsFor(sample({ priceCzk: undefined })), [
      'Sample product 1 ("Sencha") has no price.',
    ]);
  });

  it('a price of 0 or less', () => {
    for (const priceCzk of [0, -5]) {
      assert.deepEqual(errorsFor(sample({ priceCzk })), [
        'Sample product 1 ("Sencha"): the price must be more than 0 Kč.',
      ]);
    }
  });

  it('a price that is not a whole number', () => {
    for (const priceCzk of [12.5, '189']) {
      assert.deepEqual(errorsFor(sample({ priceCzk })), [
        'Sample product 1 ("Sencha"): the price must be a whole number of korunas.',
      ]);
    }
  });

  it('no stock, a stock below 0, a stock that is not a whole number', () => {
    assert.deepEqual(errorsFor(sample({ stock: undefined })), [
      'Sample product 1 ("Sencha") has no stock.',
    ]);
    assert.deepEqual(errorsFor(sample({ stock: -1 })), [
      'Sample product 1 ("Sencha"): the stock cannot be below 0.',
    ]);
    assert.deepEqual(errorsFor(sample({ stock: 1.5 })), [
      'Sample product 1 ("Sencha"): the stock must be a whole number.',
    ]);
  });

  it('an unknown group, or no group', () => {
    assert.deepEqual(errorsFor(sample({ group: 'pu-erh' })), [
      'Sample product 1 ("Sencha"): the group "pu-erh" is unknown. Use green, black, oolong, herbal, or teaware.',
    ]);
    assert.deepEqual(errorsFor(sample({ group: undefined })), [
      'Sample product 1 ("Sencha"): the group "" is unknown. Use green, black, oolong, herbal, or teaware.',
    ]);
  });

  it('no short text, or an empty one', () => {
    assert.deepEqual(errorsFor(sample({ text: undefined })), [
      'Sample product 1 ("Sencha") has no short text.',
    ]);
    assert.deepEqual(errorsFor(sample({ text: '   ' })), [
      'Sample product 1 ("Sencha") has no short text.',
    ]);
  });

  it('a photo that is not in the folder', () => {
    assert.deepEqual(errorsFor(sample({ photo: 'missing.jpg' })), [
      'Sample product 1 ("Sencha"): the photo "missing.jpg" is not in samples/photos.',
    ]);
    // The name fails the file name pattern, even if readPhoto had bytes for it.
    assert.deepEqual(errorsFor(sample({ photo: '../x.jpg' }), { '../x.jpg': TINY_JPEG }), [
      'Sample product 1 ("Sencha"): the photo "../x.jpg" is not in samples/photos.',
    ]);
  });

  it('a photo that is not a JPEG, PNG, or WebP image', () => {
    const text = new TextEncoder().encode('This is a text file, not an image.');
    assert.deepEqual(errorsFor(sample({ photo: 'x.png' }), { 'x.png': text }), [
      'Sample product 1 ("Sencha"): the photo "x.png" is not a JPEG, PNG, or WebP image.',
    ]);
  });

  it('a photo bigger than 2 MB', () => {
    const big = new Uint8Array(2_097_153);
    big.set(TINY_PNG.subarray(0, 8));
    assert.deepEqual(errorsFor(sample({ photo: 'big.png' }), { 'big.png': big }), [
      'Sample product 1 ("Sencha"): the photo "big.png" is bigger than 2 MB.',
    ]);
  });

  it('lists every error of every product, in file order', () => {
    const result = checkSamples(
      [
        sample({ priceCzk: 0 }),
        sample({ name: 'Bancha', stock: -1, group: 'blue' }),
        sample({ name: '', text: '' }),
      ],
      photos(),
    );
    assert.deepEqual(result.errors, [
      'Sample product 1 ("Sencha"): the price must be more than 0 Kč.',
      'Sample product 2 ("Bancha"): the group "blue" is unknown. Use green, black, oolong, herbal, or teaware.',
      'Sample product 2 ("Bancha"): the stock cannot be below 0.',
      'Sample product 3 has no name.',
      'Sample product 3 has no short text.',
    ]);
  });

  it('a product with no photo field has no error and no photo', () => {
    const result = checkSamples([sample()], photos());
    assert.deepEqual(result.errors, []);
    assert.equal(result.products[0]?.photo, undefined);
  });

  it('finds the photo type from the first bytes', () => {
    const result = checkSamples(
      [
        sample({ name: 'A', photo: 'a.jpg' }),
        sample({ name: 'B', photo: 'b.png' }),
        sample({ name: 'C', photo: 'c.webp' }),
      ],
      photos({ 'a.jpg': TINY_JPEG, 'b.png': TINY_PNG, 'c.webp': TINY_WEBP }),
    );
    assert.deepEqual(result.errors, []);
    assert.deepEqual(
      result.products.map((p) => p.photo?.mimeType),
      ['image/jpeg', 'image/png', 'image/webp'],
    );
    assert.deepEqual(result.products[1]?.photo?.bytes, TINY_PNG);
  });

  it('a valid set gives all products, exactly as written', () => {
    const result = checkSamples(
      [
        sample({
          name: " Pu'er ",
          group: 'black',
          text: 'Earthy — deep.',
          priceCzk: 1290,
          stock: 0,
        }),
        sample({ name: 'Cast-iron teapot', group: 'teaware' }),
      ],
      photos(),
    );
    assert.deepEqual(result.errors, []);
    assert.deepEqual(result.products, [
      {
        groupCode: 'black',
        name: " Pu'er ",
        shortText: 'Earthy — deep.',
        priceCzk: 1290,
        stock: 0,
      },
      {
        groupCode: 'teaware',
        name: 'Cast-iron teapot',
        shortText: 'A fresh, grassy green tea from Japan.',
        priceCzk: 189,
        stock: 12,
      },
    ]);
  });

  it('ignores unknown fields', () => {
    assert.deepEqual(errorsFor(sample({ colour: 'green' })), []);
  });

  it('a non-object entry counts as a product with no fields', () => {
    assert.deepEqual(errorsFor('x'), [
      'Sample product 1 has no name.',
      'Sample product 1: the group "" is unknown. Use green, black, oolong, herbal, or teaware.',
      'Sample product 1 has no short text.',
      'Sample product 1 has no price.',
      'Sample product 1 has no stock.',
    ]);
  });
});
