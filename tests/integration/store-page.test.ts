import assert from 'node:assert/strict';
import { after, before, describe, it, type TestContext } from 'node:test';
import type { CatalogStore } from '../../src/db/catalog-store.ts';
import { createApp } from '../../src/web/app.ts';
import {
  headings,
  mainOf,
  productItem,
  productNames,
  sectionOf,
  sections,
  textOf,
} from '../fixtures/html.ts';
import { openTempStore, sample, TINY_PNG } from '../fixtures/sample-sets.ts';

const NBSP = String.fromCharCode(0xa0);

const twoOfEachTea = [
  sample({ name: 'Sencha', group: 'green', priceCzk: 189, photo: 'sencha.png' }),
  sample({ name: 'Bancha', group: 'green', text: 'A plain, everyday green tea.' }),
  sample({ name: 'Lapsang Souchong — smoky', group: 'black', text: 'Smoky — pine.' }),
  sample({ name: "Pu'er", group: 'black' }),
  sample({ name: 'Tie Guan Yin', group: 'oolong' }),
  sample({ name: 'Da Hong Pao', group: 'oolong' }),
  sample({ name: 'Rooibos', group: 'herbal' }),
  sample({ name: 'Matcha 抹茶', group: 'herbal' }),
];

const photos = { 'sencha.png': TINY_PNG };

/** Opens a temp store and gets the page. The caller cleans up the store. */
async function getPage(products: unknown[]) {
  const store = await openTempStore(products, photos);
  const res = await store.app.request('/');
  return { res, body: await res.text(), store };
}

/** Gets the page of a temp store that this test cleans up at its end. */
async function getPageOnce(t: TestContext, products: unknown[]) {
  const page = await getPage(products);
  t.after(page.store.cleanup);
  return page;
}

describe('GET / (contracts/store-page.md)', () => {
  let res: Response;
  let body: string;
  let store: Awaited<ReturnType<typeof openTempStore>>;
  before(async () => {
    ({ res, body, store } = await getPage(twoOfEachTea));
  });
  after(() => store.cleanup());

  it('answers 200 with HTML that is never cached', () => {
    assert.equal(res.status, 200);
    assert.equal(res.headers.get('Content-Type'), 'text/html; charset=utf-8');
    assert.equal(res.headers.get('Cache-Control'), 'no-cache');
    assert.ok(body.includes('<title>Kettlebird — tea, teapots and cups</title>'));
  });

  it('shows the 4 tea groups in order, with the contract structure (FR-002)', () => {
    assert.deepEqual(headings(body, 2), ['Green tea', 'Black tea', 'Oolong tea', 'Herbal tea']);
    const found = sections(body);
    assert.deepEqual(
      found.map((s) => s.code),
      ['green', 'black', 'oolong', 'herbal'],
    );
    for (const section of found) {
      assert.match(section.html, new RegExp(`^\\s*<h2 id="group-${section.code}">`));
      assert.ok(section.html.includes('<ul class="products">'));
    }
  });

  it('shows Sencha in the green group with photo, name, text, and price (FR-005, FR-006)', () => {
    const sencha = store.store.listProducts().find((p) => p.name === 'Sencha');
    assert.ok(sencha);
    assert.equal(sectionOf(body, 'Sencha')?.code, 'green');
    const item = productItem(body, 'Sencha');
    assert.ok(
      item.includes(`<img src="/photos/${sencha.id}" alt="Sencha" width="800" height="600">`),
    );
    assert.ok(item.includes('<h3>Sencha</h3>'));
    assert.ok(item.includes('<p class="text">A fresh, grassy green tea from Japan.</p>'));
    const price = /<p class="price">([\s\S]*?)<\/p>/.exec(item)?.[1] ?? '';
    assert.equal(textOf(price), `189${NBSP}Kč for 100 g`);
    assert.ok(price.includes('<span class="unit">for 100 g</span>'));
  });

  it('a tea with no photo gets the placeholder, with its name as alt (FR-012, FR-013)', () => {
    const item = productItem(body, 'Bancha');
    assert.ok(
      item.includes('<img src="/static/placeholder.svg" alt="Bancha" width="800" height="600">'),
    );
  });

  it('puts the teas of a group in name order (FR-004)', () => {
    assert.deepEqual(productNames(sectionOf(body, 'Sencha')?.html ?? ''), ['Bancha', 'Sencha']);
    assert.deepEqual(productNames(sectionOf(body, 'Rooibos')?.html ?? ''), [
      'Matcha 抹茶',
      'Rooibos',
    ]);
  });

  it('shows special characters exactly as written', () => {
    const names = productNames(body);
    assert.ok(names.includes("Pu'er"));
    assert.ok(names.includes('Lapsang Souchong — smoky'));
    assert.ok(names.includes('Matcha 抹茶'));
  });

  it('offers no form, no checkout, and no inline script or style (FR-017, 002 FR-016)', () => {
    assert.ok(!body.includes('<form'));
    assert.ok(!/checkout|payment|log ?in/i.test(mainOf(body)));
    assert.equal(body.split('<script').length - 1, 1);
    assert.ok(!body.includes('style='));
  });
});

describe('GET / basket button (002 FR-001 to FR-003, SC-004)', () => {
  const products = [
    sample({ name: 'Sencha', group: 'green', stock: 12 }),
    sample({ name: 'Gyokuro', group: 'green', stock: 0 }),
    sample({ name: 'Cast-iron teapot', group: 'teaware', stock: 3 }),
    sample({ name: 'Porcelain cup', group: 'teaware', stock: 0 }),
  ];
  let body: string;
  let store: Awaited<ReturnType<typeof openTempStore>>;
  before(async () => {
    ({ body, store } = await getPage(products));
  });
  after(() => store.cleanup());

  const idOf = (name: string): number => {
    const product = store.store.listProducts().find((p) => p.name === name);
    assert.ok(product, name);
    return product.id;
  };

  for (const name of ['Sencha', 'Cast-iron teapot']) {
    it(`${name} (in stock) has one hidden button and an empty note`, () => {
      const id = idOf(name);
      assert.ok(body.includes(`<li class="product" id="product-${id}">`));
      const item = productItem(body, name);
      const buttons = item.match(/<button[^>]*>[\s\S]*?<\/button>/g) ?? [];
      assert.deepEqual(buttons, [
        `<button type="button" class="add-to-basket" data-product-id="${id}" hidden>Add to basket</button>`,
      ]);
      assert.ok(item.includes('<p class="basket-note" role="status"></p>'));
    });
  }

  for (const name of ['Gyokuro', 'Porcelain cup']) {
    it(`${name} (out of stock) has no button and no note (FR-003)`, () => {
      assert.ok(body.includes(`<li class="product" id="product-${idOf(name)}">`));
      const item = productItem(body, name);
      assert.ok(!item.includes('<button'));
      assert.ok(!item.includes('basket-note'));
      assert.ok(item.includes('Out of stock'));
    });
  }

  it('holds no stock count anywhere (001 FR-011)', () => {
    assert.ok(!body.includes('<form'));
    assert.ok(!body.includes('data-stock'));
    assert.ok(!body.includes('max='));
    const dataAttributes = body.match(/data-[a-z-]+=/g) ?? [];
    assert.deepEqual([...new Set(dataAttributes)], ['data-product-id=']);
  });
});

describe('GET / edge cases', () => {
  it('shows a long text in full', async (t) => {
    const long = 'Leaf '.repeat(400).trim();
    assert.equal(long.length, 1999);
    const { body } = await getPageOnce(t, [sample({ text: `${long}.` })]);
    assert.equal(textOf(/<p class="text">([\s\S]*?)<\/p>/.exec(body)?.[1] ?? ''), `${long}.`);
  });

  it('escapes HTML in product data (research R4)', async (t) => {
    const { body } = await getPageOnce(t, [
      sample({ name: '<b>Bold</b>', text: 'A & B "quoted"' }),
    ]);
    assert.ok(body.includes('<h3>&lt;b&gt;Bold&lt;/b&gt;</h3>'));
    assert.ok(!body.includes('<b>'));
    assert.ok(body.includes('alt="&lt;b&gt;Bold&lt;/b&gt;"'));
    assert.deepEqual(productNames(body), ['<b>Bold</b>']);
  });

  it('leaves out a group with no products (FR-015)', async (t) => {
    const { body } = await getPageOnce(
      t,
      twoOfEachTea.filter((p) => p.group !== 'oolong'),
    );
    assert.ok(!body.includes('Oolong tea'));
    assert.ok(!body.includes('group-oolong'));
  });

  it('an empty store shows "No products yet" (FR-015)', async (t) => {
    const { res, body } = await getPageOnce(t, []);
    assert.equal(res.status, 200);
    assert.equal(mainOf(body).trim(), '<p class="empty">No products yet</p>');
    assert.deepEqual(headings(body, 2), []);
  });
});

describe('GET / when the data cannot be read (FR-016)', () => {
  it('shows the closed page with 503 and no technical text', async (t) => {
    const errors: unknown[][] = [];
    t.mock.method(console, 'error', (...args: unknown[]) => {
      errors.push(args);
    });
    const failing: CatalogStore = {
      listProducts() {
        throw new Error('SQLITE_IOERR: disk I/O error at /secret/path');
      },
      getPhoto: () => undefined,
    };
    const res = await createApp({ store: failing }).request('/');
    const body = await res.text();
    assert.equal(res.status, 503);
    assert.equal(res.headers.get('Content-Type'), 'text/html; charset=utf-8');
    assert.ok(body.includes('<title>Kettlebird — closed for a moment</title>'));
    assert.equal(
      mainOf(body).trim(),
      '<p class="closed">The store is closed for a moment. Please try again later.</p>',
    );
    assert.ok(!body.includes('SQLITE'));
    assert.ok(!body.includes('Error'));
    assert.ok(!body.includes('/secret'));

    const logged = errors.flat();
    assert.ok(
      logged.includes('The store could not read its data for a page. Details for a developer:'),
    );
    assert.ok(logged.some((v) => v instanceof Error && v.message.includes('SQLITE_IOERR')));
  });
});
