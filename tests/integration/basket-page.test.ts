// The basket page and the basket area HTML (002 contracts/basket-ui.md).
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { checkBasket } from '../../src/basket/basket.ts';
import type { StoredLine } from '../../src/basket/parse-basket.ts';
import type { GroupCode } from '../../src/catalog/groups.ts';
import type { Product } from '../../src/catalog/product.ts';
import { createApp } from '../../src/web/app.ts';
import { renderBasketArea } from '../../src/web/pages/basket-page.ts';
import { failingStore } from '../fixtures/basket.ts';
import { headings, mainOf, textOf } from '../fixtures/html.ts';

const NBSP = String.fromCharCode(0xa0);

function product(
  id: number,
  name: string,
  priceCzk: number,
  stock: number,
  group: GroupCode = 'green',
  hasPhoto = true,
): Product {
  return { id, groupCode: group, name, shortText: 'Text.', priceCzk, stock, hasPhoto };
}

const sencha = product(1, 'Sencha', 189, 12);
const gyokuro = product(3, 'Gyokuro', 1290, 0);
const castIron = product(14, 'Cast-iron teapot', 1290, 3, 'teaware', false);
const products = [sencha, gyokuro, castIron];

async function area(lines: StoredLine[], list: Product[] = products): Promise<string> {
  return String(await renderBasketArea(checkBasket(lines, list)));
}

/** The inner HTML of each basket line, in order. */
function basketLines(html: string): string[] {
  return [...html.matchAll(/<li class="basket-line[^"]*"[^>]*>([\s\S]*?)<\/li>/g)].map((m) => m[0]);
}

describe('GET /basket', () => {
  it('answers the page frame, and reads no products', async () => {
    // A store that cannot read: the page still shows (the script shows the closed text).
    const res = await createApp({ store: failingStore }).request('/basket');
    assert.equal(res.status, 200);
    assert.equal(res.headers.get('Content-Type'), 'text/html; charset=utf-8');
    assert.equal(res.headers.get('Cache-Control'), 'no-cache');
    assert.equal(res.headers.get('Set-Cookie'), null);
    const body = await res.text();
    assert.ok(body.includes('<title>Kettlebird — your basket</title>'));
    assert.deepEqual(headings(body, 2), ['Your basket']);
    assert.equal(
      mainOf(body).trim(),
      [
        '<h2>Your basket</h2>',
        '<noscript><p>Turn on JavaScript in your browser to use the basket.</p></noscript>',
        '<div id="basket-area" aria-live="polite"></div>',
        '<p><a class="back-to-store" href="/">Back to the store</a></p>',
      ].join('\n'),
    );
    assert.ok(body.includes('class="basket-link" href="/basket"'));
    assert.ok(!body.includes('<form'));
  });

  it('POST /basket is 404', async () => {
    const res = await createApp({ store: failingStore }).request('/basket', { method: 'POST' });
    assert.ok([404, 405].includes(res.status));
  });
});

describe('renderBasketArea (contracts/basket-ui.md → Basket area)', () => {
  it('an in-stock line has every part', async () => {
    const html = await area([{ id: 1, amount: 2, name: 'Sencha' }]);
    const [line] = basketLines(html);
    assert.ok(line);
    assert.ok(line.startsWith('<li class="basket-line" data-product-id="1">'));
    assert.ok(line.includes('<img src="/photos/1" alt="Sencha" width="800" height="600">'));
    assert.ok(line.includes('<h3>Sencha</h3>'));
    const price = /<p class="price">([\s\S]*?)<\/p>/.exec(line)?.[1] ?? '';
    assert.equal(textOf(price), `189${NBSP}Kč for 100 g`);
    assert.ok(price.includes('<span class="unit">for 100 g</span>'));
    assert.ok(
      line.includes(
        '<button type="button" class="amount-down" aria-label="One less Sencha">−</button>',
      ),
    );
    assert.ok(
      line.includes(
        '<input type="number" class="amount-input" inputmode="numeric" min="1" step="1" value="2" aria-label="Amount of Sencha">',
      ),
    );
    assert.ok(
      line.includes(
        '<button type="button" class="amount-up" aria-label="One more Sencha">+</button>',
      ),
    );
    assert.ok(line.includes(`<p class="line-price">378${NBSP}Kč</p>`));
    assert.ok(line.includes('<p class="line-note" role="status"></p>'));
    assert.ok(
      line.includes(
        '<button type="button" class="remove" aria-label="Remove Sencha">Remove</button>',
      ),
    );
    assert.ok(!line.includes('max='));
    assert.ok(!line.includes('data-stock'));
  });

  it('teaware with no photo gets the placeholder and "each"', async () => {
    const [line] = basketLines(await area([{ id: 14, amount: 1, name: 'x' }]));
    assert.ok(
      line?.includes(
        '<img src="/static/placeholder.svg" alt="Cast-iron teapot" width="800" height="600">',
      ),
    );
    assert.ok(line?.includes('<span class="unit">each</span>'));
  });

  it('− is disabled at amount 1, and not above', async () => {
    const html = await area([
      { id: 1, amount: 1, name: 'Sencha' },
      { id: 14, amount: 2, name: 'Cast-iron teapot' },
    ]);
    const [one, two] = basketLines(html);
    assert.match(one ?? '', /<button type="button" class="amount-down"[^>]*disabled>/);
    assert.doesNotMatch(two ?? '', /class="amount-down"[^>]*disabled/);
  });

  it('an out-of-stock line has the mark and Remove, no amount controls, no line price (FR-026)', async () => {
    const html = await area([
      { id: 3, amount: 2, name: 'Gyokuro' },
      { id: 1, amount: 1, name: 'Sencha' },
    ]);
    const [line] = basketLines(html);
    assert.ok(line?.startsWith('<li class="basket-line out-of-stock" data-product-id="3">'));
    assert.ok(line?.includes('<p class="stock stock-out">Out of stock</p>'));
    assert.ok(line?.includes('class="remove" aria-label="Remove Gyokuro"'));
    for (const part of ['amount-down', 'amount-input', 'amount-up', 'line-price']) {
      assert.ok(!line?.includes(part), part);
    }
    assert.ok(
      html.includes(`<p class="total">Total <span class="total-price">189${NBSP}Kč</span></p>`),
    );
  });

  it('the total is 0 Kč when every line is out of stock', async () => {
    const html = await area([{ id: 3, amount: 2, name: 'Gyokuro' }]);
    assert.ok(html.includes(`<span class="total-price">0${NBSP}Kč</span>`));
  });

  it('the line note shows when the amount was lowered (FR-027)', async () => {
    const html = await area([{ id: 14, amount: 5, name: 'Cast-iron teapot' }]);
    assert.ok(
      html.includes('<p class="line-note" role="status">We do not have more of this in stock</p>'),
    );
    assert.ok(html.includes('value="3"'));
  });

  it('one .dropped note for each gone product, before the list (FR-028, FR-029)', async () => {
    const html = await area([
      { id: 77, amount: 1, name: "Pu'er" },
      { id: 1, amount: 1, name: 'Sencha' },
      { id: 78, amount: 1, name: '' },
    ]);
    const dropped = [...html.matchAll(/<p class="dropped">([\s\S]*?)<\/p>/g)].map((m) =>
      textOf(m[1] ?? ''),
    );
    assert.deepEqual(dropped, [
      "Pu'er is no longer in the store, so we took it out of your basket.",
      'A product is no longer in the store, so we took it out of your basket.',
    ]);
    assert.ok(html.indexOf('class="dropped"') < html.indexOf('<ul class="basket-lines">'));
  });

  it('the shipping note is under the total (FR-010)', async () => {
    const html = await area([{ id: 1, amount: 1, name: 'Sencha' }]);
    assert.ok(
      html.includes(
        '<p class="shipping-note">Shipping is not in the total. It comes at the checkout.</p>',
      ),
    );
    assert.ok(html.indexOf('class="total"') < html.indexOf('class="shipping-note"'));
  });

  it('an empty basket says so (FR-013)', async () => {
    assert.equal((await area([])).trim(), '<p class="empty">Your basket is empty</p>');
  });

  it('all dropped: the notes, then the empty text', async () => {
    const html = (await area([{ id: 77, amount: 1, name: 'Bancha' }])).trim();
    assert.equal(
      html,
      [
        '<p class="dropped">Bancha is no longer in the store, so we took it out of your basket.</p>',
        '<p class="empty">Your basket is empty</p>',
      ].join('\n'),
    );
  });

  it('escapes every product value (001 R4)', async () => {
    const evil = product(9, '<b>Tea & "Co"</b>', 100, 5);
    const html = await area(
      [
        { id: 9, amount: 1, name: 'x' },
        { id: 10, amount: 1, name: '<img src=x onerror=alert(1)>' },
      ],
      [evil],
    );
    assert.ok(!html.includes('<b>'));
    assert.ok(!html.includes('<img src=x'));
    assert.ok(html.includes('<h3>&lt;b&gt;Tea &amp; &quot;Co&quot;&lt;/b&gt;</h3>'));
    assert.ok(html.includes('alt="&lt;b&gt;Tea &amp; &quot;Co&quot;&lt;/b&gt;"'));
    assert.ok(html.includes('aria-label="Remove &lt;b&gt;Tea &amp; &quot;Co&quot;&lt;/b&gt;"'));
    assert.ok(html.includes('&lt;img src=x onerror=alert(1)&gt; is no longer in the store'));
  });

  it('has no checkout, payment, or login, no form, and no name or email field (FR-016, FR-023)', async () => {
    const html = await area([
      { id: 1, amount: 1, name: 'Sencha' },
      { id: 3, amount: 1, name: 'Gyokuro' },
    ]);
    assert.ok(!/checkout"|payment|log ?in|<form|type="email"|name="/i.test(html));
    assert.equal((html.match(/<input/g) ?? []).length, 1);
  });
});
