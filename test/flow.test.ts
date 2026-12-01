import assert from 'node:assert/strict';
import { after, before, describe, it } from 'node:test';
import { getProduct, listProducts, type ProductWithVariants } from '../src/catalog.ts';
import { cancelOrder, getOrder, getOrderByToken } from '../src/orders.ts';
import { TERMS_VERSION } from '../src/legal.ts';
import { expireUnpaidOrders, FORGET_UNPAID_AFTER_DAYS, forgetOldUnpaidOrders, syncPayment } from '../src/services.ts';
import { Client, csrfFrom, startTestApp, TINY_PNG, type TestApp } from './helpers.ts';

const PASSWORD_1 = 'zeleny-caj-123';
const PASSWORD_2 = 'cerny-caj-456';
const CUSTOMER = { name: 'Jana Nováková', email: 'jana@example.cz', street: 'Dlouhá 12', city: 'Praha', postal_code: '110 00', terms: '1' };

let t: TestApp;
let admin: Client;
let sencha: ProductWithVariants;
let teapot: ProductWithVariants;

const product = (name: string) => listProducts(t.app.services.db, { includeHidden: true }).find((p) => p.name === name)!;
const stockOf = (p: ProductWithVariants, size: number | null) =>
  getProduct(t.app.services.db, p.id)!.variants.find((v) => v.sizeGrams === size)!.stock;
const variantId = (p: ProductWithVariants, size: number | null) => p.variants.find((v) => v.sizeGrams === size)!.id;

async function login(client: Client, email: string, password: string) {
  return client.post('/admin/login', { email, password, next: '/admin/orders' });
}

async function createProduct(category: string, fields: Record<string, string>, photo?: Uint8Array<ArrayBuffer>) {
  const page = await admin.get(`/admin/products/new?category=${category}`);
  const form = new FormData();
  form.set('_csrf', csrfFrom(page.text));
  form.set('category', category);
  for (const [k, v] of Object.entries(fields)) form.set(k, v);
  if (photo) form.set('photo', new Blob([photo], { type: 'image/png' }), 'photo.png');
  return admin.post(`/admin/products/new?category=${category}`, form);
}

/** Puts items in a fresh customer's basket and submits the checkout. Returns the client and the gateway URL. */
async function checkout(items: [number, number][], customer = CUSTOMER) {
  const shopper = t.client();
  for (const [variant, quantity] of items) {
    const r = await shopper.post('/kosik/pridat', { variant: String(variant), quantity: String(quantity) });
    assert.equal(r.status, 303);
  }
  const form = await checkoutForm(shopper);
  const res = await shopper.post('/pokladna', { ...form, ...customer });
  return { shopper, res, form };
}

/** Opens the checkout page like a browser and returns its hidden fields (empty if the page redirects). */
async function checkoutForm(shopper: Client): Promise<Record<string, string>> {
  const page = await shopper.get('/pokladna');
  if (page.status !== 200) return {};
  const fields: Record<string, string> = {};
  for (const m of page.text.matchAll(/<input type="hidden" name="(checkout_id|expected_total)" value="([^"]*)">/g)) {
    fields[m[1]!] = m[2]!;
  }
  assert.ok(fields.checkout_id && fields.expected_total, 'checkout page has its hidden fields');
  return fields;
}

async function payAt(shopper: Client, gatewayUrl: string, outcome: 'pay' | 'fail' | 'cancel') {
  const page = await shopper.get(gatewayUrl);
  assert.match(page.text, /TESTOVACÍ REŽIM/);
  const back = await shopper.post(gatewayUrl, { outcome });
  assert.equal(back.status, 303);
  assert.match(back.location!, /\/objednavka\/[\w-]+\/navrat$/);
  return shopper.follow(back);
}

before(async () => {
  t = await startTestApp();
});

after(async () => {
  await t.close();
});

describe('first setup and sign-in', () => {
  it('sends a visitor of the back office to the first setup', async () => {
    const res = await t.client().get('/admin/orders');
    assert.equal(res.status, 303);
    assert.equal(res.location, '/admin/setup');
  });

  it('refuses the setup without the code from the terminal', async () => {
    const res = await t.client().post('/admin/setup', {
      code: 'WRONG-CODE',
      name1: 'Eva',
      email1: 'eva@kettlebird.example',
      password1: PASSWORD_1,
      password1b: PASSWORD_1,
      name2: 'Petr',
      email2: 'petr@kettlebird.example',
      password2: PASSWORD_2,
      password2b: PASSWORD_2,
    });
    assert.equal(res.status, 422);
    assert.match(res.text, /Kód pro první nastavení nesouhlasí/);
  });

  it('creates two owner accounts once', async () => {
    const res = await t.client().post('/admin/setup', {
      code: t.app.setup.code!,
      name1: 'Eva',
      email1: 'Eva@Kettlebird.example',
      password1: PASSWORD_1,
      password1b: PASSWORD_1,
      name2: 'Petr',
      email2: 'petr@kettlebird.example',
      password2: PASSWORD_2,
      password2b: PASSWORD_2,
    });
    assert.equal(res.status, 303);
    assert.equal(res.location, '/admin/login?hotovo=1');
    assert.equal(t.app.setup.code, null);

    const again = await t.client().get('/admin/setup');
    assert.equal(again.location, '/admin/login');
  });

  it('rejects a wrong password and accepts both owners', async () => {
    const wrong = await login(t.client(), 'eva@kettlebird.example', 'not-the-password');
    assert.equal(wrong.status, 401);

    const petr = t.client();
    assert.equal((await login(petr, 'petr@kettlebird.example', PASSWORD_2)).status, 303);

    admin = t.client();
    const ok = await login(admin, 'eva@kettlebird.example', PASSWORD_1);
    assert.equal(ok.status, 303);
    assert.equal(ok.location, '/admin/orders');
    const page = await admin.get('/admin/orders');
    assert.equal(page.status, 200);
    assert.match(page.text, /Objednávky/);
  });

  it('locks an email after 5 wrong passwords', async () => {
    const c = t.client();
    for (let i = 0; i < 5; i++) await login(c, 'petr@kettlebird.example', 'wrong-password');
    const locked = await login(c, 'petr@kettlebird.example', PASSWORD_2);
    assert.equal(locked.status, 401);
    assert.match(locked.text, /Příliš mnoho chybných pokusů/);
  });
});

describe('login throttle under parallel requests', () => {
  it('does not let parallel wrong passwords slip past the limit', async () => {
    const c = t.client();
    const results = await Promise.all(
      Array.from({ length: 12 }, () => login(c, 'nobody@kettlebird.example', 'wrong-password')),
    );
    const checked = results.filter((r) => /E-mail nebo heslo nesouhlasí/.test(r.text)).length;
    assert.ok(checked <= 5, `${checked} passwords were checked`);
  });
});

describe('back office: products', () => {
  it('refuses a form without the CSRF value', async () => {
    const res = await admin.post('/admin/products/new?category=green', { name: 'X' });
    assert.equal(res.status, 403);
  });

  it('refuses a form sent from another web site', async () => {
    const res = await t.client().post('/kosik/pridat', { variant: '1' }, { origin: 'https://evil.example' });
    assert.equal(res.status, 403);
  });

  it('adds a tea with three sizes and a photo', async () => {
    const res = await createProduct(
      'green',
      {
        name: 'Sencha Kagoshima',
        description: 'Svěží japonský zelený čaj.\n\nVoda 70 °C, 2 minuty.',
        visible: '1',
        active_50: '1',
        price_50: '89',
        stock_50: '3',
        active_100: '1',
        price_100: '159,50',
        stock_100: '10',
        price_250: '',
        stock_250: '',
      },
      TINY_PNG,
    );
    assert.equal(res.status, 303);
    sencha = product('Sencha Kagoshima');
    assert.deepEqual(
      sencha.variants.map((v) => [v.sizeGrams, v.price, v.stock, v.active]),
      [
        [50, 8900, 3, true],
        [100, 15950, 10, true],
        [250, 0, 0, false],
      ],
    );
    assert.ok(sencha.photoId);
  });

  it('adds a teapot without sizes, and a hidden tea', async () => {
    assert.equal(
      (await createProduct('teapot', { name: 'Konvice Tokoname', visible: '1', price_single: '690', stock_single: '1' })).status,
      303,
    );
    teapot = product('Konvice Tokoname');
    assert.deepEqual(
      teapot.variants.map((v) => [v.sizeGrams, v.price, v.stock]),
      [[null, 69000, 1]],
    );
    assert.equal(
      (await createProduct('black', { name: 'Starý Assam', active_50: '1', price_50: '79', stock_50: '5' })).status,
      303,
    );
    assert.equal(product('Starý Assam').visible, false);
  });

  it('shows errors for a bad form', async () => {
    const res = await createProduct('green', { name: '', active_50: '1', price_50: 'abc', stock_50: '-1' });
    assert.equal(res.status, 422);
    assert.match(res.text, /Vyplňte název/);
    assert.match(res.text, /zadejte cenu/);
    assert.match(res.text, /zadejte počet kusů/);
  });

  it('saves the kind that the owner picked in the form', async () => {
    const res = await createProduct('green', { category: 'oolong', name: 'Dong Ding', active_50: '1', price_50: '120', stock_50: '2' });
    assert.equal(res.status, 303);
    assert.equal(product('Dong Ding').category, 'oolong');
  });

  it('never gives a new photo the id of a deleted one', async () => {
    await createProduct('cup', { name: 'Šálek A', visible: '1', price_single: '120', stock_single: '4' }, TINY_PNG);
    const a = product('Šálek A');
    const form = await admin.get(`/admin/products/${a.id}`);
    const removed = await admin.post(`/admin/products/${a.id}`, {
      _csrf: csrfFrom(form.text),
      category: 'cup',
      name: 'Šálek A',
      visible: '1',
      price_single: '120',
      stock_single: '4',
      stock_shown_single: '4',
      remove_photo: '1',
    });
    assert.equal(removed.status, 303);
    assert.equal(product('Šálek A').photoId, null);
    await createProduct('cup', { name: 'Šálek B', visible: '1', price_single: '150', stock_single: '2' }, TINY_PNG);
    assert.ok(product('Šálek B').photoId! > a.photoId!, 'the cached URL of the old photo never shows the new one');
  });

  it('refuses a file that is not a photo', async () => {
    const res = await createProduct(
      'cup',
      { name: 'Šálek', price_single: '120', stock_single: '4' },
      new TextEncoder().encode('<svg xmlns="http://www.w3.org/2000/svg" onload="alert(1)"/>'),
    );
    assert.equal(res.status, 422);
    assert.match(res.text, /JPEG, PNG nebo WebP/);
  });
});

describe('store', () => {
  it('lists visible products by kind, with price and stock', async () => {
    const res = await t.client().get('/');
    assert.equal(res.status, 200);
    assert.match(res.text, /Zelené čaje/);
    assert.match(res.text, /Sencha Kagoshima/);
    assert.match(res.text, /od 89/);
    assert.match(res.text, /Konvice Tokoname/);
    assert.doesNotMatch(res.text, /Starý Assam/);
    assert.match(res.text, /Skladem/);
  });

  it('shows a product page with sizes, and hides a hidden product', async () => {
    const page = await t.client().get(`/zbozi/${sencha.id}`);
    assert.match(page.text, /50 g/);
    assert.match(page.text, /100 g/);
    assert.doesNotMatch(page.text, /250 g/);
    assert.match(page.text, /Skladem 3 ks/);
    assert.equal((await t.client().get(`/zbozi/${product('Starý Assam').id}`)).status, 404);
  });

  it('serves the photo', async () => {
    const res = await t.client().get(`/foto/${sencha.photoId}`);
    assert.equal(res.status, 200);
    assert.equal(res.headers.get('content-type'), 'image/png');
    assert.deepEqual(res.bytes, TINY_PNG);
  });

  it('keeps the basket and adds 99 CZK shipping', async () => {
    const c = t.client();
    await c.post('/kosik/pridat', { variant: String(variantId(sencha, 50)), quantity: '2' });
    await c.post('/kosik/pridat', { variant: String(variantId(teapot, null)), quantity: '1' });
    const basket = await c.get('/kosik');
    assert.match(basket.text, /Sencha Kagoshima, 50 g/);
    assert.match(basket.text.replace(/[  ]/g, ' '), /Celkem k úhradě<\/dt><dd class="grand">967 Kč/);

    await c.post('/kosik/upravit', { variant: String(variantId(teapot, null)), quantity: '0' });
    const after = await c.get('/kosik');
    assert.doesNotMatch(after.text, /Konvice Tokoname/);
  });

  it('checks the address at checkout', async () => {
    const { res } = await checkout([[variantId(sencha, 50), 1]], { ...CUSTOMER, email: 'x', postal_code: '1' });
    assert.equal(res.status, 422);
    assert.match(res.text, /platný e-mail/);
    assert.match(res.text, /PSČ má pět číslic/);
  });

  it('does not sell more than the stock', async () => {
    const { shopper, res } = await checkout([[variantId(sencha, 50), 4]]);
    assert.equal(res.status, 422);
    assert.match(res.text, /skladem je jen 3 ks/);
    assert.match((await shopper.get('/kosik')).text, /Skladem je jen 3 ks/);
  });
});

describe('order and payment', () => {
  let paidToken = '';

  it('takes stock, pays, and writes the confirmation emails', async () => {
    const { shopper, res } = await checkout([
      [variantId(sencha, 50), 2],
      [variantId(teapot, null), 1],
    ]);
    assert.equal(res.status, 303);
    assert.match(res.location!, /\/testovaci-brana\/fake_[0-9a-f]+$/);
    assert.ok(shopper.cookies.has('kb_basket'), 'the basket stays while the payment runs');
    assert.equal(stockOf(sencha, 50), 1, 'stock is held while the payment runs');
    assert.equal(stockOf(teapot, null), 0);

    const page = await payAt(shopper, res.location!, 'pay');
    assert.match(page.text, /objednávka je zaplacená/);
    assert.equal(shopper.cookies.has('kb_basket'), false, 'a paid order empties the basket');
    assert.equal(shopper.cookies.has('kb_order'), false);
    assert.doesNotMatch(page.text, /class="pill"/, 'the header shows an empty basket');
    paidToken = /\/objednavka\/([\w-]+)$/.exec(page.url)?.[1] ?? '';
    const order = getOrderByToken(t.app.services.db, paidToken)!;
    assert.equal(order.status, 'paid');
    assert.equal(order.total, 2 * 8900 + 69000 + 9900);

    const emails = t.emails();
    assert.equal(emails.length, 2, 'one email to the customer, one to the shop — not more');
    const toCustomer = emails.find((e) => e.text.includes('To: jana@example.cz'))!;
    assert.ok(toCustomer, 'confirmation for the customer');
    assert.match(toCustomer.text, /2× Sencha Kagoshima, 50 g/);
    assert.match(toCustomer.text, /Konvice Tokoname/);
    assert.match(toCustomer.text, /Doprava: 99/);
    assert.match(toCustomer.text, /Subject: =\?UTF-8\?B\?/);
    assert.ok(emails.some((e) => e.text.includes(`To: ${t.config.shopEmail}`)), 'note for the owners');

    // A product that sold out shows so in the store.
    assert.match((await t.client().get(`/zbozi/${teapot.id}`)).text, /Vyprodáno/);
  });

  it('cancels a failed payment, gives the stock back, and keeps the basket', async () => {
    const { shopper, res } = await checkout([[variantId(sencha, 50), 1]]);
    assert.equal(stockOf(sencha, 50), 0);
    const page = await payAt(shopper, res.location!, 'fail');
    assert.match(page.text, /Objednávka je zrušená/);
    assert.match(page.text, /Košík Vám zůstal uložený/);
    assert.equal(stockOf(sencha, 50), 1);
    assert.equal(shopper.cookies.get('kb_basket'), `${variantId(sencha, 50)}x1`);
    assert.equal(t.emails().length, 2, 'no email for a failed payment');
  });

  it('lets an owner mark a paid order as shipped, and emails the customer', async () => {
    const order = getOrderByToken(t.app.services.db, paidToken)!;
    const list = await admin.get('/admin/orders');
    assert.match(list.text, new RegExp(order.number));

    const detail = await admin.get(`/admin/orders/${order.id}`);
    assert.match(detail.text, /Dlouhá 12/);
    const res = await admin.post(`/admin/orders/${order.id}/ship`, { _csrf: csrfFrom(detail.text) });
    assert.equal(res.status, 303);
    const shipped = getOrder(t.app.services.db, order.id)!;
    assert.equal(shipped.status, 'shipped');
    assert.equal(shipped.shippedBy, 'Eva');
    const last = t.emails().at(-1)!;
    assert.match(last.file, /shipped-KB-/);
    assert.match(last.text, /jsme dnes odeslali/);
  });

  it('cancels an order that was not paid in time', async () => {
    const { res } = await checkout([[variantId(sencha, 100), 2]]);
    assert.equal(stockOf(sencha, 100), 8);
    const gateway = res.location!;

    assert.equal(await expireUnpaidOrders(t.app.services), 0, 'a fresh order stays');
    const later = new Date(Date.now() + 31 * 60_000);
    assert.equal(await expireUnpaidOrders(t.app.services, later), 1);
    assert.equal(stockOf(sencha, 100), 10);

    // The payment is closed at the provider too, so it cannot be paid any more.
    const shopper = t.client();
    const page = await shopper.get(gateway);
    assert.match(page.text, /platba je už uzavřená/);
  });

  it('flags an order that was paid after it was cancelled', async () => {
    const { res } = await checkout([[variantId(sencha, 100), 1]]);
    const paymentId = /fake_[0-9a-f]+/.exec(res.location!)![0];
    const db = t.app.services.db;
    const order = db.prepare('SELECT id FROM orders WHERE payment_id = ?').get(paymentId) as { id: number };
    cancelOrder(db, order.id, 'test');
    db.prepare(`UPDATE fake_payments SET status = 'paid' WHERE id = ?`).run(paymentId);

    const synced = await syncPayment(t.app.services, getOrder(db, order.id)!);
    assert.equal(synced.status, 'paid');
    assert.match(synced.attention!, /Platba přišla až po zrušení/);
    assert.equal(stockOf(sencha, 100), 9);
  });

  it('sends a double-clicked checkout to one order', async () => {
    const shopper = t.client();
    await shopper.post('/kosik/pridat', { variant: String(variantId(sencha, 100)), quantity: '1' });
    const form = await checkoutForm(shopper);
    const before = stockOf(sencha, 100);
    const body = { ...form, ...CUSTOMER };
    const [a, b] = await Promise.all([shopper.post('/pokladna', body), shopper.post('/pokladna', body)]);
    assert.equal(a.status, 303);
    assert.equal(b.status, 303);
    assert.equal(stockOf(sencha, 100), before - 1, 'stock is taken once');
    const n = t.app.services.db.prepare('SELECT COUNT(*) AS n FROM orders WHERE checkout_id = ?').get(form.checkout_id!) as { n: number };
    assert.equal(n.n, 1);

    const gateway = [a.location, b.location].find((l) => l?.includes('/testovaci-brana/'))!;
    await payAt(shopper, gateway, 'pay');
    // Back button and send again: the customer lands on the paid order.
    const again = await shopper.post('/pokladna', body);
    assert.match(again.location!, /^\/objednavka\/[\w-]+$/);
    assert.equal(stockOf(sencha, 100), before - 1);
  });

  it('accepts the provider notification and ignores junk', async () => {
    const c = t.client();
    assert.equal((await c.post('/platba/notifikace', { paymentId: 'nope' })).status, 400);
    assert.equal((await c.post('/platba/notifikace', { paymentId: `fake_${'0'.repeat(24)}` })).status, 404);
  });
});

describe('basket until the order is paid', () => {
  it('keeps the basket overnight when the customer left the payment page', async () => {
    const before = stockOf(sencha, 100);
    const { shopper, res } = await checkout([[variantId(sencha, 100), 2]]);
    assert.equal(res.status, 303);
    assert.equal(stockOf(sencha, 100), before - 2);

    // The customer closes the payment page and comes back the next morning.
    await expireUnpaidOrders(t.app.services, new Date(Date.now() + 12 * 3600_000));
    assert.equal(stockOf(sencha, 100), before);
    const basket = await shopper.get('/kosik');
    assert.match(basket.text, /Sencha Kagoshima, 100 g/);
    assert.match(basket.text, /Pokračovat k pokladně/);
    assert.doesNotMatch(basket.text, /čeká na zaplacení/);
    assert.equal(shopper.cookies.has('kb_order'), false, 'the expired order is forgotten');
    assert.equal(shopper.cookies.get('kb_basket'), `${variantId(sencha, 100)}x2`);
  });

  it('counts the stock of its own unpaid order, and replaces that order on a new checkout', async () => {
    const id = variantId(sencha, 50);
    assert.equal(stockOf(sencha, 50), 1);
    const { shopper, res } = await checkout([[id, 1]]);
    assert.equal(stockOf(sencha, 50), 0, 'the unpaid order holds the last piece');
    const first = getOrderByToken(t.app.services.db, shopper.cookies.get('kb_order')!)!;
    assert.equal(first.status, 'pending_payment');

    // Back from the payment page: the basket is there, and the held piece is still for sale to this customer.
    const basket = await shopper.get('/kosik');
    assert.doesNotMatch(basket.text, /Vyprodáno/);
    assert.match(basket.text, new RegExp(`Objednávka ${first.number} čeká na zaplacení`));
    const form = await checkoutForm(shopper);
    const again = await shopper.post('/pokladna', { ...form, ...CUSTOMER });
    assert.equal(again.status, 303);
    assert.match(again.location!, /\/testovaci-brana\//);

    const replaced = getOrder(t.app.services.db, first.id)!;
    assert.equal(replaced.status, 'cancelled');
    assert.match(replaced.cancelReason!, /novější objednávka/);
    assert.equal(stockOf(sencha, 50), 0, 'the piece moved to the new order and is not taken twice');
    assert.notEqual(shopper.cookies.get('kb_order'), first.publicToken);
    assert.match((await shopper.get(res.location!)).text, /platba je už uzavřená/, 'the first payment is closed');

    await payAt(shopper, again.location!, 'cancel');
    assert.equal(stockOf(sencha, 50), 1);
    assert.equal(shopper.cookies.get('kb_basket'), `${id}x1`);
  });

  it('refuses a new checkout while the earlier payment cannot be closed', async () => {
    const { shopper } = await checkout([[variantId(sencha, 100), 1]]);
    const payments = t.app.services.payments;
    const cancel = payments.cancel;
    payments.cancel = async () => {
      throw new Error('provider is down (test)');
    };
    try {
      const form = await checkoutForm(shopper);
      const res = await shopper.post('/pokladna', { ...form, ...CUSTOMER });
      assert.equal(res.status, 422);
      assert.match(res.text, /teď nejde zrušit/);
    } finally {
      payments.cancel = cancel;
    }
    assert.equal(await expireUnpaidOrders(t.app.services, new Date(Date.now() + 31 * 60_000)), 1);
  });

  it('fills an empty basket from a failed order', async () => {
    const id = variantId(sencha, 100);
    const { shopper, res } = await checkout([[id, 1]]);
    shopper.cookies.delete('kb_basket');
    const page = await payAt(shopper, res.location!, 'fail');
    assert.match(page.text, /Košík Vám zůstal uložený/);
    assert.equal(shopper.cookies.get('kb_basket'), `${id}x1`);
  });
});

describe('back office: editing and backup', () => {
  /** The Sencha edit form as the owner sends it. stocks: size → [typed, shown]. */
  function senchaForm(csrf: string, stocks: Record<50 | 100, [number, number]>): FormData {
    const fields = new FormData();
    fields.set('_csrf', csrf);
    fields.set('category', 'green');
    fields.set('name', 'Sencha Kagoshima');
    fields.set('description', 'Nový popis.');
    fields.set('visible', '1');
    for (const size of [50, 100] as const) {
      fields.set(`active_${size}`, '1');
      fields.set(`price_${size}`, size === 50 ? '95' : '159,50');
      fields.set(`stock_${size}`, String(stocks[size][0]));
      fields.set(`stock_shown_${size}`, String(stocks[size][1]));
    }
    return fields;
  }

  it('keeps sales that happen while an owner edits the stock', async () => {
    const s50 = stockOf(sencha, 50);
    const shown = stockOf(sencha, 100);
    const form = await admin.get(`/admin/products/${sencha.id}`);
    assert.match(form.text, new RegExp(`name="stock_100" value="${shown}"`));

    // A customer buys 2 while the form is open.
    const { shopper, res } = await checkout([[variantId(sencha, 100), 2]]);
    await payAt(shopper, res.location!, 'pay');
    assert.equal(stockOf(sencha, 100), shown - 2);

    const csrf = csrfFrom(form.text);
    const save = (typed: number) => admin.post(`/admin/products/${sencha.id}`, senchaForm(csrf, { 50: [s50, s50], 100: [typed, shown] }));
    assert.equal((await save(shown)).status, 303);
    assert.equal(stockOf(sencha, 100), shown - 2, 'an unchanged field keeps the sale');
    assert.equal(getProduct(t.app.services.db, sencha.id)!.variants[0]!.price, 9500);

    // A delivery of 11: the owner types shown + 11 into the same form.
    assert.equal((await save(shown + 11)).status, 303);
    assert.equal(stockOf(sencha, 100), shown - 2 + 11, 'only the difference is added; the sale stays');
  });

  it('adds a delivery correctly while a pending order holds stock', async () => {
    const s50 = stockOf(sencha, 50);
    const shown = stockOf(sencha, 100);
    const form = await admin.get(`/admin/products/${sencha.id}`);
    await checkout([[variantId(sencha, 100), 3]]);
    assert.equal(stockOf(sencha, 100), shown - 3, 'the pending order holds 3');

    const fields = senchaForm(csrfFrom(form.text), { 50: [s50, s50], 100: [shown + 10, shown] });
    assert.equal((await admin.post(`/admin/products/${sencha.id}`, fields)).status, 303);
    assert.equal(stockOf(sencha, 100), shown - 3 + 10);

    // The order is never paid. Its 3 pieces come back, and the delivery of 10 is counted once.
    await expireUnpaidOrders(t.app.services, new Date(Date.now() + 31 * 60_000));
    assert.equal(stockOf(sencha, 100), shown + 10);
  });

  it('refuses a checkout when the price changed after the page was shown', async () => {
    const shopper = t.client();
    await shopper.post('/kosik/pridat', { variant: String(variantId(sencha, 100)), quantity: '1' });
    const form = await checkoutForm(shopper);
    assert.equal(form.expected_total, String(15950 + 9900));

    t.app.services.db.prepare('UPDATE variants SET price = 16900 WHERE id = ?').run(variantId(sencha, 100));
    const res = await shopper.post('/pokladna', { ...form, ...CUSTOMER });
    assert.equal(res.status, 422);
    assert.match(res.text, /Ceny nebo obsah košíku se mezitím změnily/);
    assert.match(res.text, new RegExp(`name="expected_total" value="${16900 + 9900}"`));

    // The customer sees the new amount and confirms it.
    const again = await shopper.post('/pokladna', { ...form, ...CUSTOMER, expected_total: String(16900 + 9900) });
    assert.equal(again.status, 303);
    await payAt(shopper, again.location!, 'pay');
  });

  it('hides a product that the owners stopped selling', async () => {
    const form = await admin.get(`/admin/products/${teapot.id}`);
    const fields = new FormData();
    fields.set('_csrf', csrfFrom(form.text));
    fields.set('category', 'teapot');
    fields.set('name', 'Konvice Tokoname');
    fields.set('price_single', '690');
    fields.set('stock_single', '0');
    fields.set('stock_shown_single', '0');
    assert.equal((await admin.post(`/admin/products/${teapot.id}`, fields)).status, 303);
    assert.doesNotMatch((await t.client().get('/')).text, /Konvice Tokoname/);
    assert.match((await admin.get('/admin/products')).text, /Skryto/);
  });

  it('refuses to turn a tea into a teapot', async () => {
    const form = await admin.get(`/admin/products/${sencha.id}`);
    const res = await admin.post(`/admin/products/${sencha.id}`, {
      _csrf: csrfFrom(form.text),
      category: 'teapot',
      name: 'X',
    });
    assert.equal(res.status, 400);
  });

  it('downloads a backup that is one SQLite file', async () => {
    const res = await admin.get('/admin/backup');
    assert.equal(res.status, 200);
    assert.match(res.headers.get('content-disposition')!, /kettlebird-\d{12}\.db/);
    assert.equal(new TextDecoder().decode(res.bytes.slice(0, 15)), 'SQLite format 3');
  });

  it('changes a password and signs out other browsers of that owner', async () => {
    const other = t.client();
    await login(other, 'eva@kettlebird.example', PASSWORD_1);
    const page = await admin.get('/admin/account');
    const res = await admin.post('/admin/account/password', {
      _csrf: csrfFrom(page.text),
      current: PASSWORD_1,
      password: 'novy-oolong-789',
      password2: 'novy-oolong-789',
    });
    assert.equal(res.status, 303);
    assert.equal((await admin.get('/admin/orders')).status, 200, 'this browser stays in');
    assert.equal((await other.get('/admin/orders')).status, 303, 'the other browser is out');
    assert.equal((await login(t.client(), 'eva@kettlebird.example', 'novy-oolong-789')).status, 303);
  });

  it('signs out', async () => {
    const page = await admin.get('/admin/orders');
    await admin.post('/admin/logout', { _csrf: csrfFrom(page.text) });
    const res = await admin.get('/admin/orders');
    assert.equal(res.status, 303);
    assert.match(res.location!, /^\/admin\/login/);
  });
});

describe('legal pages, seller details and withdrawal', () => {
  const SELLER = {
    name: 'Eva Ptáčková',
    ico: '1234 5679',
    dic: '',
    address: 'Lipová 7\n602 00 Brno',
    register: 'Zapsána v živnostenském rejstříku.',
    phone: '+420 600 123 456',
    return_address: '',
    delivery_days: '3',
  };
  let cup: ProductWithVariants;
  let paid: { shopper: Client; token: string; number: string };

  const settingsPost = async (fields: Record<string, string>) => {
    const page = await admin.get('/admin/settings');
    return admin.post('/admin/settings', { _csrf: csrfFrom(page.text), ...fields });
  };
  const attachmentOf = (eml: string) => {
    const m = /filename="([^"]+)"\r\nContent-Transfer-Encoding: base64\r\n\r\n([A-Za-z0-9+/=\r\n]+?)\r\n--/.exec(eml);
    return m ? { name: m[1]!, text: Buffer.from(m[2]!.replace(/\r\n/g, ''), 'base64').toString('utf8') } : null;
  };

  it('warns the owners until the seller details are filled', async () => {
    admin = t.client();
    assert.equal((await login(admin, 'eva@kettlebird.example', 'novy-oolong-789')).status, 303);
    assert.match((await admin.get('/admin/orders')).text, /Obchod ještě nesmí prodávat naostro/);
    assert.match((await t.client().get('/')).text, /\[chybí IČO – doplňte v administraci\]/);

    const bad = await settingsPost({ ...SELLER, ico: '12345678', vat_payer: '1' });
    assert.equal(bad.status, 422);
    assert.match(bad.text, /poslední je kontrolní/);
    assert.match(bad.text, /Plátce DPH musí uvést DIČ/);

    const ok = await settingsPost(SELLER);
    assert.equal(ok.status, 303);
    const page = await admin.get(ok.location!);
    assert.match(page.text, /Uloženo/);
    assert.doesNotMatch(page.text, /nesmí prodávat naostro/);
    assert.match(page.text, /value="12345679"/);
  });

  it('shows the seller and the legal links on every store page', async () => {
    const home = await t.client().get('/');
    assert.match(home.text, /Prodávající: Eva Ptáčková, IČO 12345679, sídlo Lipová 7, 602 00 Brno/);
    for (const href of ['/obchodni-podminky', '/ochrana-osobnich-udaju', '/odstoupeni']) {
      assert.ok(home.text.includes(`href="${href}"`), href);
      assert.equal((await t.client().get(href)).status, 200, href);
    }
    const terms = await t.client().get('/obchodni-podminky');
    assert.match(terms.text, /Prodávající není plátcem DPH/);
    assert.match(terms.text, /do 3 pracovních dnů/);
    assert.match(terms.text, /Vzorový formulář pro odstoupení od smlouvy/);
    assert.ok(terms.text.includes(`<a href="${t.config.baseUrl}/odstoupeni">`), 'the withdrawal address is a link');
    const privacy = await t.client().get('/ochrana-osobnich-udaju');
    assert.match(privacy.text, /kb_basket/);
    assert.match(privacy.text, /do 1 roku/);
  });

  it('takes no order without consent to the terms', async () => {
    assert.equal(
      (await createProduct('cup', { name: 'Šálek Hagi', visible: '1', price_single: '250', stock_single: '10' })).status,
      303,
    );
    cup = product('Šálek Hagi');
    const { res } = await checkout([[variantId(cup, null), 1]], { ...CUSTOMER, terms: '' });
    assert.equal(res.status, 422);
    assert.match(res.text, /souhlasíte s obchodními podmínkami/);
    assert.match(res.text, /Objednat s povinností platby/);
    assert.equal(stockOf(cup, null), 10);
  });

  it('records the terms version and sends the terms with the confirmation', async () => {
    const before = t.emails().length;
    const { shopper, res } = await checkout([[variantId(cup, null), 2]]);
    const page = await payAt(shopper, res.location!, 'pay');
    const token = /\/objednavka\/([\w-]+)/.exec(page.url)![1]!;
    const order = getOrderByToken(t.app.services.db, token)!;
    assert.equal(order.status, 'paid');
    assert.equal(order.termsVersion, TERMS_VERSION);
    assert.ok(page.text.includes(`href="/odstoupeni?t=${token}"`));
    paid = { shopper, token, number: order.number };

    const confirmation = t.emails().slice(before).find((e) => e.text.includes(`To: ${CUSTOMER.email}`))!;
    assert.ok(confirmation.text.includes(`/odstoupeni?t=${token}`));
    assert.match(confirmation.text, /Prodávající: Eva Ptáčková, IČO 12345679/);
    const attachment = attachmentOf(confirmation.text);
    assert.equal(attachment?.name, `obchodni-podminky-${TERMS_VERSION}.txt`);
    assert.match(attachment!.text, /^OBCHODNÍ PODMÍNKY/);
    assert.match(attachment!.text, /Eva Ptáčková/);
  });

  it('refuses a withdrawal when the email does not match the order', async () => {
    const before = t.emails().length;
    const res = await t.client().post('/odstoupeni', { order_number: paid.number, name: 'Cizí Člověk', email: 'cizi@example.cz' });
    assert.equal(res.status, 422);
    assert.match(res.text, /s tímto číslem a e-mailem jsme nenašli/);
    const unknown = await t.client().post('/odstoupeni', { order_number: 'KB-99999', name: 'Cizí Člověk', email: 'cizi@example.cz' });
    assert.equal(unknown.status, 422);
    assert.equal(unknown.text.match(/jsme nenašli[^<]*/)![0], res.text.match(/jsme nenašli[^<]*/)![0], 'same answer: no hint');
    assert.equal(t.emails().length, before, 'no email to a stranger');
  });

  it('refuses a withdrawal from an order that is not paid', async () => {
    const { shopper, res } = await checkout([[variantId(cup, null), 1]]);
    assert.equal(res.status, 303);
    const pending = getOrderByToken(t.app.services.db, shopper.cookies.get('kb_order')!)!;
    const r = await t.client().post('/odstoupeni', { order_number: pending.number, name: CUSTOMER.name, email: CUSTOMER.email });
    assert.equal(r.status, 422);
    assert.match(r.text, /ještě není zaplacená/);
  });

  it('withdraws in two steps, confirms by email at once, and shows it to the owners', async () => {
    const form = await paid.shopper.get(`/odstoupeni?t=${paid.token}`);
    assert.ok(form.text.includes(`name="order_number" value="${paid.number}"`));
    assert.match(form.text, /name="email" type="email" value="jana@example.cz"/);

    const step1 = await paid.shopper.post('/odstoupeni', {
      order_number: paid.number.toLowerCase(),
      name: CUSTOMER.name,
      email: 'JANA@example.cz',
      items_note: '1× Šálek Hagi',
    });
    assert.equal(step1.status, 200);
    assert.match(step1.text, /Potvrdit odstoupení od smlouvy/);
    const formId = /name="form_id" value="([^"]+)"/.exec(step1.text)![1]!;

    const before = t.emails().length;
    const body = { order_number: paid.number, name: CUSTOMER.name, email: 'JANA@example.cz', items_note: '1× Šálek Hagi', form_id: formId };
    const done = await paid.shopper.post('/odstoupeni/potvrdit', body);
    assert.equal(done.status, 200);
    assert.match(done.text, /Odstoupení jsme přijali/);
    const sent = t.emails().slice(before);
    assert.equal(sent.length, 2);
    const receipt = sent.find((e) => e.text.includes(`To: ${CUSTOMER.email}`))!;
    assert.match(receipt.text, /Vracené zboží: 1× Šálek Hagi/);
    assert.match(receipt.text, /Lipová 7, 602 00 Brno/);
    assert.ok(sent.some((e) => e.text.includes(`To: ${t.config.shopEmail}`)));

    const again = await paid.shopper.post('/odstoupeni/potvrdit', body);
    assert.equal(again.status, 200);
    assert.equal(t.emails().length, before + 2, 'a second submit sends nothing new');

    const orders = await admin.get('/admin/orders');
    assert.match(orders.text, /Odstoupení od smlouvy k vyřízení: 1/);
    const id = getOrderByToken(t.app.services.db, paid.token)!.id;
    const detail = await admin.get(`/admin/orders/${id}`);
    assert.match(detail.text, /Vrací: 1× Šálek Hagi/);
    assert.ok(detail.text.includes(`verze ${TERMS_VERSION}`));
    const action = /action="(\/admin\/withdrawals\/\d+\/handled)"/.exec(detail.text)![1]!;
    const handled = await admin.post(action, { _csrf: csrfFrom(detail.text) });
    assert.equal(handled.status, 303);
    assert.match((await admin.get(handled.location!)).text, /Vyřízeno .*\(Eva\)/);
    assert.doesNotMatch((await admin.get('/admin/orders')).text, /k vyřízení/);
  });

  it('clears personal data of unpaid orders after a year, and keeps paid ones', async () => {
    const { shopper, res } = await checkout([[variantId(cup, null), 1]], { ...CUSTOMER, email: 'zapomen@example.cz' });
    await payAt(shopper, res.location!, 'fail');
    const later = new Date(Date.now() + (FORGET_UNPAID_AFTER_DAYS + 1) * 24 * 3600_000);
    assert.ok(forgetOldUnpaidOrders(t.app.services, later) >= 1);
    const db = t.app.services.db;
    assert.equal((db.prepare(`SELECT count(*) AS n FROM orders WHERE email = 'zapomen@example.cz'`).get() as { n: number }).n, 0);
    assert.equal(getOrderByToken(db, paid.token)!.customer.email, CUSTOMER.email);
  });
});

describe('free shipping above 1 000 Kč', () => {
  let pot: ProductWithVariants;
  const plain = (s: string) => s.replace(/[  ]/g, ' ');

  it('charges shipping up to exactly 1 000 Kč and tells how much is missing', async () => {
    assert.equal(
      (await createProduct('teapot', { name: 'Konvice Banko', visible: '1', price_single: '500', stock_single: '10' })).status,
      303,
    );
    pot = product('Konvice Banko');
    const c = t.client();
    await c.post('/kosik/pridat', { variant: String(variantId(pot, null)), quantity: '1' });
    const one = plain((await c.get('/kosik')).text);
    assert.match(one, /Doprava \(Česká republika\)<\/dt><dd>99 Kč/);
    assert.match(one, /Nakupte ještě za více než 500 Kč a dopravu máte zdarma/);

    await c.post('/kosik/upravit', { variant: String(variantId(pot, null)), quantity: '2' });
    const exactly = plain((await c.get('/kosik')).text);
    assert.match(exactly, /Celkem k úhradě<\/dt><dd class="grand">1 099 Kč/, '1 000 Kč is not above 1 000 Kč');
    assert.match(exactly, /Přidejte ještě cokoli a dopravu máte zdarma/);
    assert.match(exactly, /Při nákupu zboží nad 1 000 Kč je doprava zdarma/, 'the footer states the rule');
  });

  it('ships an order above 1 000 Kč for free, and says so everywhere', async () => {
    const before = t.emails().length;
    const { shopper, res, form } = await checkout([[variantId(pot, null), 3]]);
    assert.equal(form.expected_total, '150000', 'the checkout total has no shipping');
    const basket = plain((await shopper.get('/kosik')).text);
    assert.match(basket, /Doprava \(Česká republika\)<\/dt><dd>zdarma/);
    assert.doesNotMatch(basket, /dopravu máte zdarma/);

    const page = await payAt(shopper, res.location!, 'pay');
    const order = getOrderByToken(t.app.services.db, /\/objednavka\/([\w-]+)/.exec(page.url)![1]!)!;
    assert.equal(order.status, 'paid');
    assert.equal(order.shipping, 0);
    assert.equal(order.total, 150000);
    assert.match(plain(page.text), /Doprava \(Česká republika\)<\/dt><dd>zdarma/);

    const confirmation = t.emails().slice(before).find((e) => e.text.includes(`To: ${CUSTOMER.email}`))!;
    assert.match(confirmation.text, /Doprava: zdarma/);
    assert.match((await admin.get(`/admin/orders/${order.id}`)).text, /Doprava<\/td><td class="num">zdarma/);
  });

  it('refuses the order when a price change moves it under the limit', async () => {
    const shopper = t.client();
    await shopper.post('/kosik/pridat', { variant: String(variantId(pot, null)), quantity: '3' });
    const form = await checkoutForm(shopper);
    assert.equal(form.expected_total, '150000');
    // The store now charges 99 Kč for the same goods: 3 × 300 Kč = 900 Kč.
    t.app.services.db.prepare('UPDATE variants SET price = 30000 WHERE id = ?').run(variantId(pot, null));
    const res = await shopper.post('/pokladna', { ...form, ...CUSTOMER });
    assert.equal(res.status, 422);
    assert.match(res.text, /Ceny nebo obsah košíku se mezitím změnily/);
    assert.match(plain(res.text), /K zaplacení 999 Kč/);
  });
});
