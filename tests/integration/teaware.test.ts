// Teapots and cups in their own group (user story 4, scenarios 1 and 2).
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { headings, productItem, productNames, sectionOf } from '../fixtures/html.ts';
import { openTempStore, sample } from '../fixtures/sample-sets.ts';

describe('teapots and cups', () => {
  it('show in "Teapots and cups" after "Herbal tea", priced for one item', async (t) => {
    const temp = await openTempStore([
      sample({ name: 'Cast-iron teapot', group: 'teaware', priceCzk: 1290, stock: 3 }),
      sample({ name: 'Porcelain cup', group: 'teaware', priceCzk: 249, stock: 0 }),
      sample({ name: 'Rooibos', group: 'herbal' }),
    ]);
    t.after(temp.cleanup);
    const body = await (await temp.app.request('/')).text();

    assert.deepEqual(headings(body, 2), ['Herbal tea', 'Teapots and cups']);
    assert.ok(body.includes('<h2 id="group-teaware">Teapots and cups</h2>'));

    const teaware = sectionOf(body, 'Cast-iron teapot');
    assert.equal(teaware?.code, 'teaware');
    assert.deepEqual(productNames(teaware?.html ?? ''), ['Cast-iron teapot', 'Porcelain cup']);
    for (const name of ['Cast-iron teapot', 'Porcelain cup']) {
      assert.ok(productItem(body, name).includes('<span class="unit">each</span>'), name);
    }
    assert.ok(
      productItem(body, 'Porcelain cup').includes('<p class="stock stock-out">Out of stock</p>'),
    );
    assert.ok(
      productItem(body, 'Cast-iron teapot').includes('<p class="stock stock-in">In stock</p>'),
    );
  });
});
