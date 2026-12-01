import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { DatabaseSync } from 'node:sqlite';
import { openDb } from '../src/db.ts';
import { addProduct } from '../src/products.ts';
import { legalTexts } from '../src/settings.ts';
import { t } from '../src/texts.ts';
import { goodAddress, serve, Visitor } from './helpers.ts';

/** The block of the terms tick on the checkout page: box, label, links and message. */
function tick(html: string): string {
  return html.match(/<div class="field tick" id="field-terms">[\s\S]*?<\/div>/)?.[0] ?? '';
}

async function shopWithBasket(db: DatabaseSync) {
  const sencha = addProduct(db, { name: 'Sencha', kind: 'green', description: '', price: 320, stock: 5 });
  const app = await serve(db);
  const visitor = new Visitor(app.url);
  await visitor.post('/basket/add', { product: String(sencha), size: '100' });
  return { app, visitor };
}

test('until the owners write them, the terms page and the privacy page say the text is missing', async (ctx) => {
  const db = openDb(':memory:');
  assert.deepEqual(legalTexts(db), { terms: '', privacy: '' });
  const app = await serve(db);
  ctx.after(app.close);

  const terms = await (await fetch(`${app.url}/terms`)).text();
  assert.ok(terms.includes(t.termsTitle));
  assert.ok(terms.includes(t.termsMissing));
  const privacy = await (await fetch(`${app.url}/privacy`)).text();
  assert.ok(privacy.includes(t.privacyTitle));
  assert.ok(privacy.includes(t.privacyMissing));
});

test('the terms page and the privacy page show the text from the settings', async (ctx) => {
  const db = openDb(':memory:');
  db.prepare('UPDATE settings SET terms_text = ?, privacy_text = ?').run(
    '1. Úvod\nProdávající je Kettlebird.\n\n2. Ceny <včetně DPH>',
    'Vaše údaje používáme jen k vyřízení objednávky.',
  );
  const app = await serve(db);
  ctx.after(app.close);

  const terms = await (await fetch(`${app.url}/terms`)).text();
  assert.ok(!terms.includes(t.termsMissing));
  assert.ok(terms.includes('<p>1. Úvod<br>\nProdávající je Kettlebird.</p>'));
  assert.ok(terms.includes('<p>2. Ceny &lt;včetně DPH&gt;</p>'), 'the text is escaped');
  const privacy = await (await fetch(`${app.url}/privacy`)).text();
  assert.ok(privacy.includes('<p>Vaše údaje používáme jen k vyřízení objednávky.</p>'));
});

test('checkout has the terms tick, with links to the terms page and the privacy page', async (ctx) => {
  const db = openDb(':memory:');
  const { app, visitor } = await shopWithBasket(db);
  ctx.after(app.close);

  const block = tick(await visitor.page('/checkout'));
  assert.match(block, /<input type="checkbox" id="terms" name="terms" value="yes" required>/);
  assert.match(block, /<label for="terms">Souhlasím s obchodními podmínkami<\/label>/);
  assert.equal(t.acceptTerms, 'Souhlasím s obchodními podmínkami');
  assert.match(block, /<a href="\/terms" target="_blank" rel="noopener">/);
  assert.match(block, /<a href="\/privacy" target="_blank" rel="noopener">/);
});

test('with no tick, the payment does not start and the form shows a message', async (ctx) => {
  const db = openDb(':memory:');
  const { app, visitor } = await shopWithBasket(db);
  ctx.after(app.close);

  const { terms: _, ...noTick } = goodAddress;
  const res = await visitor.post('/checkout', noTick);
  assert.equal(res.status, 422);
  const html = await res.text();
  assert.ok(tick(html).includes(t.checkoutErrors.termsMissing));
  assert.ok(html.includes(t.checkoutFormHasErrors));
  assert.match(html, /name="email" value="jana@example.cz"/);
  assert.equal(app.payment.started, 0);
  assert.equal(db.prepare('SELECT count(*) AS n FROM orders').get()?.n, 0);

  const wrongValue = await visitor.post('/checkout', { ...goodAddress, terms: 'no' });
  assert.equal(wrongValue.status, 422);

  const ticked = await visitor.post('/checkout', goodAddress);
  assert.equal(ticked.status, 303);
  assert.equal(app.payment.started, 1);
});

test('the tick stays when another field is wrong', async (ctx) => {
  const db = openDb(':memory:');
  const { app, visitor } = await shopWithBasket(db);
  ctx.after(app.close);

  const html = await (await visitor.post('/checkout', { ...goodAddress, email: '' })).text();
  assert.match(tick(html), /name="terms" value="yes" required checked>/);
  assert.ok(!tick(html).includes('class="error"'));
});
