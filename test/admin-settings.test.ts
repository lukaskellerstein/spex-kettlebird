import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { DatabaseSync } from 'node:sqlite';
import { openDb } from '../src/db.ts';
import { addProduct } from '../src/products.ts';
import { legalTexts, mailAddress, shippingCharge } from '../src/settings.ts';
import { t } from '../src/texts.ts';
import { csrfOf, goodAddress, mailHeader, outboxMails, owner, serve, Visitor } from './helpers.ts';

type Settings = { shipping: string; terms: string; privacy: string; mail_from: string };

const good: Settings = {
  shipping: '149',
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
  return { shipping: shippingCharge(db), ...legalTexts(db), mailFrom: mailAddress(db) };
}

const START = { shipping: 99, terms: '', privacy: '', mailFrom: 'obchod@kettlebird.invalid' };

test('the settings page shows the shipping charge, the two texts and the sender address', async () => {
  const db = openDb(':memory:');
  assert.deepEqual(current(db), START);
  const { url, close } = await serve(db);
  try {
    const html = await (await owner(db, url)).page('/admin/settings');
    assert.match(html, /<form class="admin" method="post" action="\/admin\/settings" enctype="multipart\/form-data">/);
    assert.match(html, /name="shipping" value="99"/);
    assert.match(html, /<textarea[^>]*name="terms"[^>]*><\/textarea>/);
    assert.match(html, /<textarea[^>]*name="privacy"[^>]*><\/textarea>/);
    assert.match(html, /name="mail_from" value="obchod@kettlebird.invalid"/);
  } finally {
    await close();
  }
});

test('the settings page saves the shipping charge, the two texts and the sender address', async () => {
  const db = openDb(':memory:');
  const { url, close } = await serve(db);
  try {
    const visitor = await owner(db, url);
    const res = await saveSettings(visitor, { shipping: '0' });
    assert.equal(res.status, 303);
    assert.equal(res.headers.get('location'), '/admin/settings?saved');
    assert.deepEqual(current(db), { shipping: 0, terms: good.terms, privacy: good.privacy, mailFrom: good.mail_from });

    const page = await visitor.page('/admin/settings?saved');
    assert.ok(page.includes(t.admin.settingsSaved));
    assert.match(page, /name="shipping" value="0"/);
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

test('a wrong shipping charge, a wrong email or a too long text shows a message and saves nothing', async () => {
  const db = openDb(':memory:');
  const { url, close } = await serve(db);
  try {
    const visitor = await owner(db, url);
    const e = t.admin.errors;
    const cases: [Partial<Settings>, string][] = [
      [{ shipping: '-1' }, e.shippingWrong],
      [{ shipping: '12.5' }, e.shippingWrong],
      [{ shipping: '' }, e.shippingWrong],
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
    const res = await saveSettings(visitor, { shipping: '-5', terms: 'Moje podmínky' });
    const html = await res.text();
    assert.match(html, /name="shipping" value="-5"/);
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
    await customer.post('/basket/add', { product: String(sencha) });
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
