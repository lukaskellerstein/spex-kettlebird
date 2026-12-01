import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { productItem, productNames, sectionOf } from '../fixtures/html.ts';
import { openTempStore, sample } from '../fixtures/sample-sets.ts';

describe('the stock mark on the store page (FR-008 to FR-011)', () => {
  it('shows In stock or Out of stock, keeps the product in place, and never shows the count', async (t) => {
    const temp = await openTempStore([
      sample({ name: 'Sencha', stock: 4817 }),
      sample({ name: 'Bancha', stock: 0 }),
      sample({ name: 'Gyokuro', stock: 1 }),
    ]);
    t.after(temp.cleanup);
    const body = await (await temp.app.request('/')).text();

    for (const name of ['Sencha', 'Gyokuro']) {
      assert.ok(
        productItem(body, name).includes('<p class="stock stock-in">In stock</p>'),
        `${name} is in stock`,
      );
    }
    const bancha = productItem(body, 'Bancha');
    assert.ok(bancha.includes('<p class="stock stock-out">Out of stock</p>'));
    assert.ok(!bancha.includes('In stock'));

    // Out of stock stays in its group, in its place in the name order (FR-009).
    const green = sectionOf(body, 'Bancha');
    assert.equal(green?.code, 'green');
    assert.deepEqual(productNames(green?.html ?? ''), ['Bancha', 'Gyokuro', 'Sencha']);

    // The count is never in the HTML, not even in an attribute (FR-011).
    assert.ok(!body.includes('4817'));
  });
});
