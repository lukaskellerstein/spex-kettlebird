import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { BasketEntry } from '../../src/basket.ts';
import { groupCatalog } from '../../src/catalog.ts';
import { catalogPage } from '../../src/views/catalog-page.ts';
import { NBSP, gyokuro, konvice, sencha } from './fixtures.ts';

async function render(basket: BasketEntry[]): Promise<string> {
  return String(await catalogPage(groupCatalog([sencha(), gyokuro(), konvice()]), basket));
}

function card(body: string, slug: string): string {
  const at = body.indexOf(`id="${slug}"`);
  assert.ok(at > 0, `card ${slug} is on the page`);
  return body.slice(body.lastIndexOf('<article', at), body.indexOf('</article>', at));
}

test('a card in stock has the add button', async () => {
  const sen = card(await render([]), 'sencha-kagoshima');
  assert.ok(sen.includes('action="/kosik/pridat"'));
  assert.ok(sen.includes('name="slug" value="sencha-kagoshima"'));
  assert.ok(sen.includes('Do košíku'));
  assert.ok(!sen.includes('disabled'));
  assert.ok(!sen.includes('in-basket'));
});

test('a card out of stock has no button', async () => {
  assert.ok(!card(await render([]), 'gyokuro').includes('Do košíku'));
  const inBasket = card(await render([{ slug: 'gyokuro', amount: 2 }]), 'gyokuro');
  assert.ok(!inBasket.includes('Do košíku'));
  assert.ok(!inBasket.includes('V košíku'));
});

test('a card shows the amount in the basket', async () => {
  const sen = card(await render([{ slug: 'sencha-kagoshima', amount: 2 }]), 'sencha-kagoshima');
  assert.ok(sen.includes(`V košíku: 2${NBSP}ks`));
  assert.ok(!sen.includes('víc nemáme'));
  assert.ok(!sen.includes('disabled'));
});

test('at the stock limit the button is off', async () => {
  const kon = card(await render([{ slug: 'litinova-konvice', amount: 3 }]), 'litinova-konvice');
  assert.ok(kon.includes('disabled'));
  assert.ok(kon.includes(`V košíku: 3${NBSP}ks · víc nemáme`));
});
