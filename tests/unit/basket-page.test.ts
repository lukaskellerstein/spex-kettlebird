import { test } from 'node:test';
import assert from 'node:assert/strict';
import { priceBasket } from '../../src/basket.ts';
import type { BasketEntry } from '../../src/basket.ts';
import type { Product } from '../../src/catalog.ts';
import { basketPage } from '../../src/views/basket-page.ts';
import { NBSP, bySlug, gyokuro, konvice, sencha } from './fixtures.ts';

const e = (slug: string, amount: number): BasketEntry => ({ slug, amount });

async function render(entries: BasketEntry[], products: Product[] = [sencha(), gyokuro(), konvice()]): Promise<string> {
  return String(await basketPage(priceBasket(entries, bySlug(...products))));
}

function line(body: string, slug: string): string {
  const at = body.indexOf(`data-slug="${slug}"`);
  assert.ok(at > 0, `line ${slug} is on the page`);
  return body.slice(body.lastIndexOf('<li', at), body.indexOf('</li>', at));
}

test('lines show what the basket holds', async () => {
  const body = await render([e('sencha-kagoshima', 2), e('litinova-konvice', 1)]);
  assert.equal(body.match(/class="basket-line"/g)?.length, 2);
  assert.ok(body.indexOf('data-slug="sencha-kagoshima"') < body.indexOf('data-slug="litinova-konvice"'));
  const sen = line(body, 'sencha-kagoshima');
  for (const part of [
    'Sencha Kagoshima',
    `100${NBSP}g · 220${NBSP}Kč`,
    'value="2"',
    'max="12"',
    'Změnit',
    `440${NBSP}Kč`,
    'Odebrat',
  ]) {
    assert.ok(sen.includes(part), part);
  }
  assert.ok(body.includes('Celkem bez dopravy'));
  assert.ok(body.includes(`1${NBSP}730${NBSP}Kč`));
});

test('a sold-out line has only Odebrat', async () => {
  const body = await render([e('gyokuro', 2), e('sencha-kagoshima', 1)]);
  const gyo = line(body, 'gyokuro');
  assert.ok(gyo.includes('Není skladem'));
  assert.ok(gyo.includes('Odebrat'));
  assert.ok(!gyo.includes('name="amount"'));
  assert.ok(!gyo.includes('Změnit'));
  assert.match(body, new RegExp(`Celkem bez dopravy: <strong>220${NBSP}Kč</strong>`));
});

test('the stock note shows at the stock', async () => {
  assert.ok(line(await render([e('litinova-konvice', 3)]), 'litinova-konvice').includes(`Máme jen 3${NBSP}ks.`));
  assert.ok(!(await render([e('litinova-konvice', 2)])).includes('Máme jen'));
});

test('the amount field has a label', async () => {
  const body = await render([e('sencha-kagoshima', 1)]);
  assert.ok(body.includes('Množství'));
  assert.match(body, /<label[^>]*>[^<]*Množství/);
});

test('an empty basket says so', async () => {
  const body = await render([]);
  assert.ok(body.includes('Košík je prázdný.'));
  assert.ok(body.includes('href="/"'));
  assert.ok(!body.includes('basket-line'));
  assert.ok(!body.includes('Celkem'));
});

test('names are escaped', async () => {
  const body = await render([e('sencha-kagoshima', 1)], [sencha({ name: '<b>Test</b>' })]);
  assert.ok(body.includes('&lt;b&gt;Test&lt;/b&gt;'));
  assert.ok(!body.includes('<b>Test</b>'));
});
