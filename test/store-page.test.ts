import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { openDb } from '../src/db.ts';
import { addProduct, setHidden, type NewProduct } from '../src/products.ts';
import { t } from '../src/texts.ts';
import { cards, serve } from './helpers.ts';

const svg = new TextEncoder().encode('<svg xmlns="http://www.w3.org/2000/svg" width="1" height="1"/>');
const jpeg = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0, 16, 0x4a, 0x46, 0x49, 0x46]);

function item(over: Partial<NewProduct>): NewProduct {
  return { name: 'Sencha', kind: 'green', description: 'Svěží japonský čaj.', price: 320, stock: 5, ...over };
}

async function getPage(url: string): Promise<string> {
  const res = await fetch(url);
  assert.equal(res.status, 200);
  assert.match(res.headers.get('content-type') ?? '', /^text\/html; charset=utf-8/);
  return res.text();
}

test('prices show in whole koruny with a space between thousands', () => {
  assert.equal(t.price(0), '0 Kč');
  assert.equal(t.price(99), '99 Kč');
  assert.equal(t.price(1290), '1 290 Kč');
  assert.equal(t.price(1234567), '1 234 567 Kč');
  // The same text as "1 290 Kč", with spaces that never break the line.
  assert.equal(t.price(1290).replace(/ /g, ' '), '1 290 Kč');
});

test('groups show in the store order with Czech names, and an empty group does not show', async (ctx) => {
  const db = openDb(':memory:');
  addProduct(db, item({ kind: 'teaware', name: 'Litinová konvice' }));
  addProduct(db, item({ kind: 'herbal', name: 'Máta peprná' }));
  addProduct(db, item({ kind: 'green', name: 'Sencha' }));
  addProduct(db, item({ kind: 'black', name: 'Assam', hidden: true }));
  const app = await serve(db);
  ctx.after(app.close);

  const html = await getPage(`${app.url}/`);
  const groups = [...html.matchAll(/<h2>([^<]*)<\/h2>/g)].map((m) => m[1]);
  assert.deepEqual(groups, [t.kinds.green, t.kinds.herbal, t.kinds.teaware]);
  assert.deepEqual(
    Object.values(t.kinds),
    ['Zelené čaje', 'Černé čaje', 'Oolongy', 'Bylinné čaje', 'Konvice a šálky'],
  );
  assert.ok(!html.includes(t.kinds.black), 'a kind with only hidden products does not show');
  assert.ok(!html.includes(t.kinds.oolong));
  assert.match(html, /<html lang="cs">/);
});

test('each product shows photo, name, short text, price and stock', async (ctx) => {
  const db = openDb(':memory:');
  const pot = addProduct(
    db,
    item({
      kind: 'teaware',
      name: 'Litinová konvice',
      description: 'Konvice z litiny, 0,8 l.',
      price: 1290,
      stock: 0,
      photo: { bytes: jpeg, type: 'image/jpeg' },
    }),
  );
  const sencha = addProduct(db, item({ photo: { bytes: svg, type: 'image/svg+xml' } }));
  const app = await serve(db);
  ctx.after(app.close);

  const found = cards(await getPage(`${app.url}/`));
  const potCard = found.get('Litinová konvice') ?? '';
  assert.match(potCard, new RegExp(`<img src="/photos/${pot}\\?v=1" alt="Litinová konvice"`));
  assert.ok(potCard.includes('Konvice z litiny, 0,8 l.'));
  assert.ok(potCard.includes('1 290 Kč'));
  assert.ok(potCard.includes(t.soldOut));
  assert.equal(t.soldOut, 'Vyprodáno');
  assert.ok(!potCard.includes(t.inStock));

  const senchaCard = found.get('Sencha') ?? '';
  assert.match(senchaCard, new RegExp(`<img src="/photos/${sencha}\\?v=1"`));
  assert.ok(senchaCard.includes('320 Kč'));
  assert.ok(senchaCard.includes(t.inStock));
  assert.equal(t.inStock, 'Skladem');
  assert.ok(!senchaCard.includes(t.soldOut));
});

test('a photo URL answers with the stored bytes and content type', async (ctx) => {
  const db = openDb(':memory:');
  const pot = addProduct(db, item({ kind: 'teaware', photo: { bytes: jpeg, type: 'image/jpeg' } }));
  const sencha = addProduct(db, item({ photo: { bytes: svg, type: 'image/svg+xml' } }));
  const app = await serve(db);
  ctx.after(app.close);

  const potRes = await fetch(`${app.url}/photos/${pot}`);
  assert.equal(potRes.status, 200);
  assert.equal(potRes.headers.get('content-type'), 'image/jpeg');
  assert.deepEqual(new Uint8Array(await potRes.arrayBuffer()), jpeg);

  const senchaRes = await fetch(`${app.url}/photos/${sencha}`);
  assert.equal(senchaRes.headers.get('content-type'), 'image/svg+xml');
  assert.equal(senchaRes.headers.get('x-content-type-options'), 'nosniff');
  assert.match(senchaRes.headers.get('content-security-policy') ?? '', /sandbox/);
  assert.deepEqual(new Uint8Array(await senchaRes.arrayBuffer()), svg);
});

test('a hidden product does not show, and its photo URL answers 404', async (ctx) => {
  const db = openDb(':memory:');
  const gyokuro = addProduct(db, item({ name: 'Gyokuro', photo: { bytes: svg, type: 'image/svg+xml' } }));
  addProduct(db, item({ name: 'Bancha' }));
  setHidden(db, gyokuro, true);
  const app = await serve(db);
  ctx.after(app.close);

  const html = await getPage(`${app.url}/`);
  assert.ok(!html.includes('Gyokuro'));
  assert.ok(!html.includes(`/photos/${gyokuro}`));
  assert.ok(cards(html).has('Bancha'));

  assert.equal((await fetch(`${app.url}/photos/${gyokuro}`)).status, 404);
  assert.equal((await fetch(`${app.url}/photos/9999`)).status, 404);
  assert.equal((await fetch(`${app.url}/photos/abc`)).status, 404);
});

test('product text is escaped in the page', async (ctx) => {
  const db = openDb(':memory:');
  addProduct(db, item({ name: '<script>alert(1)</script>', description: 'a & b "c"' }));
  const app = await serve(db);
  ctx.after(app.close);

  const html = await getPage(`${app.url}/`);
  assert.ok(!html.includes('<script>alert(1)</script>'));
  assert.ok(html.includes('&lt;script&gt;alert(1)&lt;/script&gt;'));
  assert.ok(html.includes('a &amp; b &quot;c&quot;'));
});

test('a store with nothing to show says so', async (ctx) => {
  const app = await serve(openDb(':memory:'));
  ctx.after(app.close);

  const html = await getPage(`${app.url}/`);
  assert.ok(html.includes(t.storeEmpty));
  assert.equal(cards(html).size, 0);
});

test('all page texts come from one texts file: no Czech text in other source files', () => {
  const czech = /[áčďéěíňóřšťúůýžÁČĎÉĚÍŇÓŘŠŤÚŮÝŽ]/;
  const dir = new URL('../src/', import.meta.url);
  const files = readdirSync(dir, { recursive: true, encoding: 'utf8' }).filter(
    (f) => f.endsWith('.ts') && f !== 'texts.ts' && f !== 'seed-data.ts',
  );
  assert.ok(files.length > 0);
  for (const file of files) {
    const source = readFileSync(new URL(file, dir), 'utf8');
    assert.doesNotMatch(source, czech, `${file} has Czech text: move it to src/texts.ts`);
  }
});
