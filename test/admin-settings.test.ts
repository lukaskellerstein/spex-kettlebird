import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { DatabaseSync } from 'node:sqlite';
import { openDb } from '../src/db.ts';
import { addProduct } from '../src/products.ts';
import { legalTexts, mailAddress, shippingCharge, shippingRule } from '../src/settings.ts';
import { t } from '../src/texts.ts';
import { csrfOf, goodAddress, mailHeader, outboxMails, owner, serve, Visitor } from './helpers.ts';

type Settings = { shipping: string; free_shipping_over: string; terms: string; privacy: string; mail_from: string };

const good: Settings = {
  shipping: '149',
  free_shipping_over: '2000',
  terms: '1. Úvod\nProdávající je Kettlebird.\n\n2. Ceny jsou s DPH.',
  privacy: 'Vaše údaje používáme jen k vyřízení objednávky.',
  mail_from: 'obchod@kettlebird.cz',
};

/** Sends the settings form as the browser does: multipart, with the CSRF token of the page. */
async function saveSettings(visitor: Visitor, values: Partial<Settings>, csrf?: string): Promise<Response> {
  const form = new FormData();
  form.set('csrf', csrf ?? csrfOf(await visitor.page('/admin/settings')));
  for (const [name, value] of Object.entries({ ...good, ...values })) form.set(name, value);
  return visitor.postMultipart('/admin/settings', form);
}

function current(db: DatabaseSync) {
  return { shipping: shippingCharge(db), freeOver: shippingRule(db).freeOver, ...legalTexts(db), mailFrom: mailAddress(db) };
}

const START = { shipping: 99, freeOver: 1000, terms: '', privacy: '', mailFrom: 'obchod@kettlebird.invalid' };

test('the settings page shows the shipping charge, the free-shipping limit, the two texts and the sender address', async () => {
  const db = openDb(':memory:');
  assert.deepEqual(current(db), START);
  const { url, close } = await serve(db);
  try {
    const html = await (await owner(db, url)).page('/admin/settings');
    assert.match(html, /<form class="admin" method="post" action="\/admin\/settings" enctype="multipart\/form-data">/);
    assert.match(html, /name="shipping" value="99"/);
    assert.match(html, /name="free_shipping_over" value="1000"/);
    assert.match(html, /<textarea[^>]*name="terms"[^>]*><\/textarea>/);
    assert.match(html, /<textarea[^>]*name="privacy"[^>]*><\/textarea>/);
    assert.match(html, /name="mail_from" value="obchod@kettlebird.invalid"/);
  } finally {
    await close();
  }
});

test('the settings page saves the shipping charge, the free-shipping limit, the two texts and the sender address', async () => {
  const db = openDb(':memory:');
  const { url, close } = await serve(db);
  try {
    const visitor = await owner(db, url);
    const res = await saveSettings(visitor, { shipping: '0' });
    assert.equal(res.status, 303);
    assert.equal(res.headers.get('location'), '/admin/settings?saved');
    assert.deepEqual(current(db), { shipping: 0, freeOver: 2000, terms: good.terms, privacy: good.privacy, mailFrom: good.mail_from });

    const page = await visitor.page('/admin/settings?saved');
    assert.ok(page.includes(t.admin.settingsSaved));
    assert.match(page, /name="shipping" value="0"/);
    assert.match(page, /name="free_shipping_over" value="2000"/);
    assert.ok(page.includes('Prodávající je Kettlebird.'));
  } finally {
    await close();
  }
});

test('a long text of the terms is saved whole', async () => {
  const db = openDb(':memory:');
  const { url, close } = await serve(db);
  try {
    const visitor = await owner(db, url);
    const long = 'Článek o dodání zboží a reklamaci. '.repeat(1500);
    const res = await saveSettings(visitor, { terms: long });
    assert.equal(res.status, 303);
    assert.equal(legalTexts(db).terms, long.trim());
  } finally {
    await close();
  }
});

test('a wrong shipping charge, a wrong limit, a wrong email or a too long text shows a message and saves nothing', async () => {
  const db = openDb(':memory:');
  const { url, close } = await serve(db);
  try {
    const visitor = await owner(db, url);
    const e = t.admin.errors;
    const cases: [Partial<Settings>, string][] = [
      [{ shipping: '-1' }, e.shippingWrong],
      [{ shipping: '12.5' }, e.shippingWrong],
      [{ shipping: '' }, e.shippingWrong],
      [{ shipping: '1234567' }, e.shippingWrong],
      [{ free_shipping_over: '-1' }, e.freeOverWrong],
      [{ free_shipping_over: '999.5' }, e.freeOverWrong],
      [{ free_shipping_over: '1 000' }, e.freeOverWrong],
      [{ free_shipping_over: '1234567' }, e.freeOverWrong],
      [{ free_shipping_over: 'zdarma' }, e.freeOverWrong],
      [{ mail_from: 'obchod@' }, e.mailFromWrong],
      [{ mail_from: '' }, e.mailFromWrong],
      [{ mail_from: 'Kettlebird <obchod@kettlebird.cz>' }, e.mailFromWrong],
      [{ mail_from: 'obchod@kettlebird.cz\r\nBcc: x@example.cz' }, e.mailFromWrong],
      [{ privacy: 'x'.repeat(100_001) }, e.tooLong],
    ];
    for (const [values, message] of cases) {
      const res = await saveSettings(visitor, values);
      assert.equal(res.status, 422, JSON.stringify(values).slice(0, 80));
      const html = await res.text();
      assert.ok(html.includes(message), message);
      assert.deepEqual(current(db), START);
    }
    const res = await saveSettings(visitor, { shipping: '-5', free_shipping_over: '12x', terms: 'Moje podmínky' });
    const html = await res.text();
    assert.match(html, /name="shipping" value="-5"/);
    assert.match(html, /name="free_shipping_over" value="12x"/);
    assert.ok(html.includes('Moje podmínky'), 'the form keeps what the owner typed');
  } finally {
    await close();
  }
});

test('checkout, the terms page, the privacy page and the next mail use a change at once', async () => {
  const db = openDb(':memory:');
  const sencha = addProduct(db, { name: 'Sencha', kind: 'green', description: '', price: 320, stock: 5 });
  const app = await serve(db);
  try {
    const admin = await owner(db, app.url);
    const customer = new Visitor(app.url);
    await customer.post('/basket/add', { product: String(sencha), size: '100' });
    assert.ok((await customer.page('/checkout')).includes(t.price(99)));

    assert.equal((await saveSettings(admin, good)).status, 303);

    const checkout = await customer.page('/checkout');
    assert.ok(checkout.includes(t.price(149)));
    assert.ok(checkout.includes(t.price(469)));
    assert.ok((await customer.page('/terms')).includes('Prodávající je Kettlebird.'));
    assert.ok((await customer.page('/privacy')).includes(good.privacy));

    const payUrl = (await customer.post('/checkout', goodAddress)).headers.get('location') ?? '';
    const back = (await customer.post(payUrl, { action: 'pay' })).headers.get('location') ?? '';
    assert.equal((await customer.get(back)).status, 200);
    const [mail] = outboxMails(app.outbox);
    assert.ok(mail);
    assert.equal(mailHeader(mail.text, 'From'), 'Kettlebird <obchod@kettlebird.cz>');
    assert.ok(mail.text.includes(t.price(149)));
  } finally {
    await app.close();
  }
});

test('an empty free-shipping limit turns free shipping off, and basket and checkout use a new limit at once', async () => {
  const db = openDb(':memory:');
  const pot = addProduct(db, { name: 'Litinová konvice', kind: 'teaware', description: '', price: 600, stock: 5 });
  const app = await serve(db);
  try {
    const admin = await owner(db, app.url);
    const customer = new Visitor(app.url);
    await customer.post('/basket/add', { product: String(pot) });
    const rule = (limit: number) => t.freeShippingRule(limit);
    assert.ok((await customer.page('/basket')).includes(rule(1000)));
    assert.ok((await customer.page('/checkout')).includes(t.price(699)));

    assert.equal((await saveSettings(admin, { shipping: '99', free_shipping_over: '500' })).status, 303);
    assert.equal(shippingRule(db).freeOver, 500);
    const basket = await customer.page('/basket');
    assert.ok(basket.includes(rule(500)));
    assert.ok(!basket.includes(t.price(699)));
    const checkout = await customer.page('/checkout');
    assert.ok(checkout.includes(rule(500)));
    assert.ok(checkout.includes(t.price(600)) && !checkout.includes(t.price(699)));

    assert.equal((await saveSettings(admin, { shipping: '99', free_shipping_over: '  ' })).status, 303);
    assert.equal(shippingRule(db).freeOver, null);
    assert.match(await admin.page('/admin/settings'), /name="free_shipping_over" value=""/);
    const off = await customer.page('/basket');
    assert.ok(!off.includes('Doprava zdarma'));
    assert.ok(off.includes(t.price(699)));
    assert.ok((await customer.page('/checkout')).includes(t.price(699)));

    assert.equal((await saveSettings(admin, { shipping: '99', free_shipping_over: '1000' })).status, 303);
    assert.equal(shippingRule(db).freeOver, 1000);
  } finally {
    await app.close();
  }
});

test('the settings page needs sign-in and the CSRF token', async () => {
  const db = openDb(':memory:');
  const { url, close } = await serve(db);
  try {
    const stranger = new Visitor(url);
    const page = await stranger.get('/admin/settings');
    assert.equal(page.status, 303);
    assert.equal(page.headers.get('location'), '/admin/sign-in');
    const post = await saveSettings(stranger, good, 'x');
    assert.equal(post.status, 303);
    assert.equal(post.headers.get('location'), '/admin/sign-in');

    const visitor = await owner(db, url);
    assert.equal((await saveSettings(visitor, good, 'wrong')).status, 403);
    assert.deepEqual(current(db), START);

    assert.match(await visitor.page('/admin'), /<a href="\/admin\/settings">/);
  } finally {
    await close();
  }
});
