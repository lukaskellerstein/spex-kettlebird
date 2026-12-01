import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { after, before, describe, it } from 'node:test';
import { categories, createProduct } from '../src/catalog.ts';
import { markPaid, orderById, orderByToken, placeOrder, refundOrder, setPaymentRef } from '../src/orders.ts';
import type { PaymentProvider } from '../src/payments.ts';
import { addAdmin, addDemoProducts, type Client, CUSTOMER, makeShop, startServer, stockOf } from './helpers.ts';

const JPEG = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), crypto.randomBytes(200)]);

describe('store, with test payments', () => {
  const t = makeShop();
  const ids = addDemoProducts(t.shop);
  let srv: Awaited<ReturnType<typeof startServer>>;
  before(async () => (srv = await startServer(t.shop)));
  after(() => srv.close());

  it('shows the catalog grouped by kind, with stock', async () => {
    const r = await srv.client().get('/');
    assert.equal(r.status, 200);
    assert.match(r.text, /<section class="category" id="green">/);
    assert.match(r.text, /<section class="category" id="teapots">/);
    assert.doesNotMatch(r.text, /id="black"/, 'empty categories are not shown');
    assert.match(r.text, /from €6.50/);
    assert.match(r.text, /Only 3 left/);
    assert.match(r.headers.get('content-security-policy')!, /default-src 'self'/);
  });

  it('shows sizes on the product page; a sold-out size cannot be chosen', async () => {
    const r = await srv.client().get('/p/sencha');
    assert.equal(r.status, 200);
    assert.match(r.text, /50 g/);
    assert.match(r.text, new RegExp(`value="${ids.tea250}"[^>]*disabled`));
    assert.equal((await srv.client().get('/p/nope')).status, 404);
  });

  it('runs the whole order: basket, checkout, pay, confirmation', async () => {
    const c = srv.client();
    let r = await c.post('/basket/add', { variant: String(ids.tea50), qty: '2' });
    assert.equal(r.status, 303);
    r = await c.post('/basket/add', { variant: String(ids.pot), qty: '1' });
    r = await c.get('/basket');
    assert.match(r.text, /Sencha, 50 g/);
    assert.match(r.text, /Glass teapot/);
    assert.match(r.text, /<span class="count">3<\/span>/);

    r = await c.post('/basket/update', { [`qty_${ids.pot}`]: '0', [`qty_${ids.tea50}`]: '3', go: 'checkout' });
    assert.equal(r.location, '/checkout');
    r = await c.get('/checkout');
    assert.match(r.text, /Pay €24.40/, '3 × 6.50 + 4.90 shipping');

    r = await c.post('/checkout', { ...CUSTOMER, email: 'bad' });
    assert.equal(r.status, 400);
    assert.match(r.text, /valid email/);
    assert.match(r.text, /value="Jana Novak"/, 'keeps what the customer typed');

    r = await c.post('/checkout', CUSTOMER);
    assert.equal(r.status, 303);
    assert.match(r.location, /^\/pay\/test\//);
    assert.equal(stockOf(t.shop, ids.tea50), 7, 'stock is reserved');

    const payPage = r.location;
    r = await c.post(payPage, { action: 'pay' });
    assert.match(r.location, /^\/order\//);
    r = await c.get(r.location);
    assert.match(r.text, /Thank you for your order/);
    assert.match(r.text, /Order 1001/);
    assert.equal(c.cookies.has('kb_basket'), false, 'the basket is empty after payment');

    await t.shop.mailer.kick();
    assert.ok(t.transport.sent.some((m) => m.to === CUSTOMER.email && /order 1001/.test(m.subject)));
  });

  it('a cancelled payment gives stock back and keeps the basket', async () => {
    const c = srv.client();
    await c.post('/basket/add', { variant: String(ids.pot), qty: '1' });
    const before = stockOf(t.shop, ids.pot);
    let r = await c.post('/checkout', CUSTOMER);
    assert.equal(stockOf(t.shop, ids.pot), before - 1);
    r = await c.post(r.location, { action: 'cancel' });
    assert.equal(r.location, '/basket?n=cancelled');
    assert.equal(stockOf(t.shop, ids.pot), before);
    r = await c.get(r.location);
    assert.match(r.text, /You cancelled the payment/);
    assert.match(r.text, /Glass teapot/);
  });

  it('tells the customer when stock ran out before checkout', async () => {
    const c = srv.client();
    await c.post('/basket/add', { variant: String(ids.tea100), qty: '2' });
    placeOrder(t.shop, new Map([[ids.tea100, 1]]), CUSTOMER); // someone was faster
    const r = await c.post('/checkout', CUSTOMER);
    assert.equal(r.status, 409);
    assert.match(r.text, /We have only 1 of Sencha, 100 g/);
  });

  it('refuses a form posted from another website', async () => {
    const r = await srv.client().post('/basket/add', { variant: String(ids.pot) }, { Origin: 'https://evil.example' });
    assert.equal(r.status, 403);
  });

  it('shows the about page and an unknown page', async () => {
    assert.match((await srv.client().get('/info')).text, /small family tea shop/);
    assert.equal((await srv.client().get('/nothing-here')).status, 404);
    assert.equal((await srv.client().get('/static/style.css')).status, 200);
    assert.equal((await srv.client().get('/static/..%2Fpackage.json')).status, 404);
  });
});

describe('the basket stays until its order is paid', () => {
  const t = makeShop();
  const ids = addDemoProducts(t.shop);
  let srv: Awaited<ReturnType<typeof startServer>>;
  before(async () => (srv = await startServer(t.shop)));
  after(() => srv.close());

  /** Checks out what is in the basket. Returns the order. */
  const checkout = async (c: Client) => {
    const r = await c.post('/checkout', CUSTOMER);
    assert.match(r.location, /^\/pay\/test\//);
    return orderByToken(t.shop, r.location.split('/').at(-1)!)!;
  };

  it('a link to an old order (from the email) does not empty a new basket', async () => {
    const c = srv.client();
    await c.post('/basket/add', { variant: String(ids.pot), qty: '1' });
    const order = await checkout(c);
    await c.post(`/pay/test/${order.token}`, { action: 'pay' });
    await c.get(`/order/${order.token}`);
    assert.equal(c.cookies.has('kb_basket'), false, 'paid: the basket is empty');

    // The next morning: three teas in the basket, then a click on the link in yesterday's email.
    await c.post('/basket/add', { variant: String(ids.tea50), qty: '3' });
    const r = await c.get(`/order/${order.token}`);
    assert.match(r.text, /Thank you for your order/);
    assert.match(r.text, /<span class="count">3<\/span>/);
    assert.match((await c.get('/basket')).text, /Sencha, 50 g/);
  });

  it('empties the basket after payment, also when the customer never comes back from the payment page', async () => {
    const c = srv.client();
    await c.post('/basket/add', { variant: String(ids.pot), qty: '1' });
    const order = await checkout(c);
    markPaid(t.shop, order.id); // the payment provider tells us; the customer closed the tab
    await c.get('/');
    assert.equal(c.cookies.has('kb_basket'), false);
  });

  it('gives the stock back when the customer leaves the payment page with the back button', async () => {
    const c = srv.client();
    await c.post('/basket/add', { variant: String(ids.tea100), qty: '2' }); // all we have
    const order = await checkout(c);
    assert.equal(stockOf(t.shop, ids.tea100), 0, 'reserved for the order');

    const r = await c.get('/checkout');
    assert.equal(r.status, 200);
    assert.doesNotMatch(r.text, /sold out|We have only/);
    assert.equal(stockOf(t.shop, ids.tea100), 2, 'the stock is back');
    assert.equal(orderById(t.shop, order.id)!.status, 'cancelled');
    assert.match((await c.get('/basket')).text, /Sencha, 100 g/);

    // A second try works and empties the basket.
    const again = await checkout(c);
    await c.post(`/pay/test/${again.token}`, { action: 'pay' });
    await c.get(`/order/${again.token}`);
    assert.equal(c.cookies.has('kb_basket'), false);
  });

  it('empties the basket when we refund the paid order before the customer comes back', async () => {
    const c = srv.client();
    await c.post('/basket/add', { variant: String(ids.pot), qty: '1' });
    const order = await checkout(c);
    t.fake.setState(order.payment_ref!, 'paid');
    markPaid(t.shop, order.id); // the customer closed the tab on the payment page
    assert.equal(await refundOrder(t.shop, order.id), true);
    await c.get('/');
    assert.equal(c.cookies.has('kb_basket'), false);
  });
});

describe('back office', () => {
  const t = makeShop();
  const ids = addDemoProducts(t.shop);
  let srv: Awaited<ReturnType<typeof startServer>>;
  let admin: { email: string; password: string };
  before(async () => {
    srv = await startServer(t.shop);
    admin = await addAdmin(t.shop);
  });
  after(() => srv.close());

  it('needs a login', async () => {
    const r = await srv.client().get('/admin/orders');
    assert.equal(r.status, 303);
    assert.equal(r.location, '/admin/login?next=%2Fadmin%2Forders');
    const wrong = await srv.client().post('/admin/login', { email: admin.email, password: 'wrong password!' });
    assert.equal(wrong.status, 401);
  });

  it('does not redirect to another site after login', async () => {
    const r = await srv.client().post('/admin/login', { ...admin, next: '//evil.example/admin' });
    assert.equal(r.location, '/admin/orders');
  });

  it('refuses a form without the CSRF token', async () => {
    const c = srv.client();
    await c.login(admin.email, admin.password);
    const r = await c.post('/admin/settings', { shipping_fee: '0' });
    assert.equal(r.status, 403);
  });

  it('adds a tea with three sizes, edits it, and hides it', async () => {
    const c = srv.client();
    const csrf = await c.login(admin.email, admin.password);
    const green = t.db.get<{ id: number }>(`SELECT id FROM categories WHERE slug = 'green'`)!.id;

    let r = await c.get(`/admin/products/new?category=${green}`);
    assert.match(r.text, /name="price_250"/);

    r = await c.post('/admin/products/new', {
      _csrf: csrf, category: String(green), name: 'Gyokuro', description: 'Shade-grown.',
      active_50: '1', price_50: '9.90', stock_50: '12',
      active_100: '1', price_100: 'abc', stock_100: '5',
      price_250: '', stock_250: '0',
    });
    assert.equal(r.status, 400, 'a bad price is refused');
    assert.match(r.text, /Write a price/);

    r = await c.post('/admin/products/new', {
      _csrf: csrf, category: String(green), name: 'Gyokuro', description: 'Shade-grown.',
      active_50: '1', price_50: '9.90', stock_50: '12',
      active_100: '1', price_100: '17,50', stock_100: '5',
      price_250: '', stock_250: '0',
    });
    assert.equal(r.status, 303);
    const id = Number(/\/admin\/products\/(\d+)/.exec(r.location)![1]);
    const variants = t.db.all<{ size_grams: number; price: number; stock: number; active: number }>(
      'SELECT size_grams, price, stock, active FROM variants WHERE product_id = ? ORDER BY size_grams', id);
    assert.deepEqual(variants.map((v) => ({ ...v })), [
      { size_grams: 50, price: 990, stock: 12, active: 1 },
      { size_grams: 100, price: 1750, stock: 5, active: 1 },
      { size_grams: 250, price: 0, stock: 0, active: 0 },
    ]);
    let store = await srv.client().get('/p/gyokuro');
    assert.match(store.text, /€17.50/);
    assert.doesNotMatch(store.text, /250 g/, 'a size that is not for sale is not shown');

    r = await c.post(`/admin/products/${id}`, {
      _csrf: csrf, category: String(green), name: 'Gyokuro', description: 'Shade-grown.', hidden: '1',
      active_50: '1', price_50: '9.90', stock_50: '12', before_50: '12',
      active_100: '1', price_100: '17.50', stock_100: '5', before_100: '5',
      price_250: '0.00', stock_250: '0', before_250: '0',
    });
    assert.equal(r.status, 303);
    store = await srv.client().get('/p/gyokuro');
    assert.equal(store.status, 404, 'a hidden product is gone from the store');
    assert.doesNotMatch((await srv.client().get('/')).text, /Gyokuro/);
  });

  it('uploads a photo and serves it', async () => {
    const c = srv.client();
    const csrf = await c.login(admin.email, admin.password);
    let r = await c.request('POST', `/admin/products/${ids.potId}/photo`, {
      body: Buffer.from('<svg></svg>'), headers: { 'Content-Type': 'image/svg+xml', 'X-CSRF-Token': csrf } });
    assert.equal(r.status, 400, 'only real images');
    r = await c.request('POST', `/admin/products/${ids.potId}/photo`, {
      body: JPEG, headers: { 'Content-Type': 'image/jpeg', 'X-CSRF-Token': csrf } });
    assert.equal(r.status, 200);
    const photoId = t.db.get<{ photo_id: number }>('SELECT photo_id FROM products WHERE id = ?', ids.potId)!.photo_id;
    const img = await fetch(`${srv.base}/photo/${photoId}`);
    assert.equal(img.headers.get('content-type'), 'image/jpeg');
    assert.deepEqual(Buffer.from(await img.arrayBuffer()), JPEG);
  });

  it('lists paid orders to ship and marks one as shipped', async () => {
    const c = srv.client();
    const csrf = await c.login(admin.email, admin.password);
    const order = placeOrder(t.shop, new Map([[ids.tea50, 1]]), { ...CUSTOMER, note: 'Ring twice <please>' });
    let r = await c.get('/admin/orders');
    assert.doesNotMatch(r.text, /Jana Novak/, 'unpaid orders are not in "To ship"');

    const { markPaid } = await import('../src/orders.ts');
    markPaid(t.shop, order.id);
    r = await c.get('/admin/orders');
    assert.match(r.text, /Jana Novak/);
    r = await c.get(`/admin/orders/${order.id}`);
    assert.match(r.text, /Ring twice &lt;please&gt;/, 'customer text is escaped');

    r = await c.post(`/admin/orders/${order.id}/ship`, { _csrf: csrf, tracking: 'PKG-42' });
    assert.equal(r.status, 303);
    assert.equal(orderById(t.shop, order.id)!.status, 'shipped');
    await t.shop.mailer.kick();
    assert.ok(t.transport.sent.some((m) => /on its way/.test(m.subject) && /PKG-42/.test(m.text)));
  });

  it('cancels a paid order and refunds it, after a tick in the confirm box', async () => {
    const c = srv.client();
    const csrf = await c.login(admin.email, admin.password);
    const order = placeOrder(t.shop, new Map([[ids.tea50, 2]]), CUSTOMER);
    const { ref } = await t.fake.start(order, []);
    setPaymentRef(t.shop, order.id, ref);
    t.fake.setState(ref, 'paid');
    markPaid(t.shop, order.id);
    const stock = stockOf(t.shop, ids.tea50);

    let r = await c.get(`/admin/orders/${order.id}`);
    assert.match(r.text, /Cancel and refund this order/);

    r = await c.post(`/admin/orders/${order.id}/refund`, { _csrf: csrf });
    assert.equal(r.status, 400);
    assert.match(r.text, /Tick the box to confirm/);
    assert.match(r.text, /<details class="refund" open>/, 'the form stays open');
    assert.equal(orderById(t.shop, order.id)!.status, 'paid', 'no tick, no refund');

    r = await c.post(`/admin/orders/${order.id}/refund`, { _csrf: csrf, confirm: '1' });
    assert.equal(r.status, 303);
    assert.equal(r.location, `/admin/orders/${order.id}?n=refunded`);
    const refunded = orderById(t.shop, order.id)!;
    assert.equal(refunded.status, 'cancelled');
    assert.equal(refunded.refund_ref, `${ref}_refund`);
    assert.equal(stockOf(t.shop, ids.tea50), stock + 2);

    r = await c.get(r.location);
    assert.match(r.text, /Cancelled, refunded/);
    assert.doesNotMatch(r.text, /Mark as shipped|Cancel and refund this order/, 'nothing left to do');
    assert.doesNotMatch((await c.get('/admin/orders')).text, new RegExp(`/admin/orders/${order.id}"`), 'gone from "To ship"');
    const total = t.shop.fmt.money(order.total);
    assert.ok((await srv.client().get(`/order/${order.token}`)).text.includes(`we gave back the full amount, ${total}.`));

    await t.shop.mailer.kick();
    const email = t.transport.sent.find((m) => /is cancelled/.test(m.subject))!;
    assert.equal(email.to, CUSTOMER.email);
    assert.ok(email.text.includes(`full amount: ${total}.`));

    r = await c.post(`/admin/orders/${order.id}/refund`, { _csrf: csrf, confirm: '1' });
    assert.equal(r.location, `/admin/orders/${order.id}`, 'a second refund does nothing');
  });

  it('saves settings and adds a category', async () => {
    const c = srv.client();
    const csrf = await c.login(admin.email, admin.password);
    let r = await c.post('/admin/settings', { _csrf: csrf, shipping_fee: '3.50', free_from: '', info_text: 'Hello.\n\nWe are open.' });
    assert.equal(r.status, 303);
    assert.equal(t.db.setting('shipping_fee'), '350');
    assert.equal(t.db.setting('free_shipping_from'), '0');
    r = await c.post('/admin/categories', { _csrf: csrf, name: 'White tea', kind: 'sizes' });
    assert.equal(r.status, 303);
    assert.ok(t.db.get(`SELECT 1 FROM categories WHERE slug = 'white-tea' AND has_sizes = 1`));
  });

  it('downloads a backup of all data', async () => {
    const c = srv.client();
    await c.login(admin.email, admin.password);
    const res = await fetch(`${srv.base}/admin/backup`, { headers: { Cookie: [...c.cookies].map(([k, v]) => `${k}=${v}`).join('; ') } });
    assert.equal(res.status, 200);
    assert.match(res.headers.get('content-disposition')!, /kettlebird-\d{4}-\d{2}-\d{2}\.sqlite/);
    const bytes = Buffer.from(await res.arrayBuffer());
    assert.equal(bytes.subarray(0, 15).toString(), 'SQLite format 3');
  });

  it('logs out', async () => {
    const c = srv.client();
    const csrf = await c.login(admin.email, admin.password);
    await c.post('/admin/logout', { _csrf: csrf });
    assert.equal((await c.get('/admin/orders')).status, 303);
  });
});

describe('free shipping from 1 000 Kč, in a store that sells in Czech crowns', () => {
  const t = makeShop({ currency: 'CZK', locale: 'cs-CZ', country: 'CZ' });
  const green = categories(t.db).find((c) => c.slug === 'green')!;
  const teaId = createProduct(t.db, {
    name: 'Gyokuro',
    categoryId: green.id,
    description: 'Sweet and deep.',
    hidden: false,
    variants: [{ sizeGrams: 100, price: 25000, stock: 10, stockBefore: null, active: true }], // 250 Kč
  });
  const tea = t.db.get<{ id: number }>('SELECT id FROM variants WHERE product_id = ?', teaId)!.id;
  let srv: Awaited<ReturnType<typeof startServer>>;
  before(async () => (srv = await startServer(t.shop)));
  after(() => srv.close());

  it('the owners write "1 000" in Settings; from then on, 1 000 Kč of tea ships free', async () => {
    const admin = await addAdmin(t.shop);
    const owner = srv.client();
    const csrf = await owner.login(admin.email, admin.password);
    let r = await owner.post('/admin/settings', { _csrf: csrf, shipping_fee: '89', free_from: '1 000', info_text: 'Hello.' });
    assert.equal(r.status, 303);
    assert.equal(t.db.setting('free_shipping_from'), '100000', '1 000 Kč in haléře');
    assert.match((await owner.get('/admin/settings')).text, /name="free_from" value="1000.00"/);

    const c = srv.client();
    await c.post('/basket/add', { variant: String(tea), qty: '3' });
    r = await c.get('/basket');
    assert.match(r.text, /Shipping<br><small class="muted">Free shipping from 1\s000,00\sKč<\/small><\/td><td class="num">89,00\sKč</, '750 Kč pays shipping');

    await c.post('/basket/add', { variant: String(tea), qty: '1' });
    r = await c.get('/basket');
    assert.match(r.text, /Shipping<\/td><td class="num">Free</, 'exactly 1 000 Kč ships free');

    r = await c.get('/checkout');
    assert.match(r.text, /Pay 1\s000,00\sKč/);
    r = await c.post('/checkout', CUSTOMER);
    const order = orderByToken(t.shop, r.location.split('/').at(-1)!)!;
    assert.deepEqual([order.currency, order.subtotal, order.shipping, order.total], ['CZK', 100000, 0, 100000]);
  });
});

describe('Stripe webhook', () => {
  const secret = 'whsec_test_secret';
  // A provider that never calls the network: these tests only check the webhook.
  const offline: PaymentProvider = {
    name: 'stripe',
    async start() {
      return { url: 'https://checkout.stripe.com/test', ref: 'cs_test_1' };
    },
    async check() {
      return 'open';
    },
    async cancel() {
      return 'cancelled';
    },
    async refund() {
      return 're_test_1';
    },
  };
  const t = makeShop({ payments: 'stripe', stripeWebhookSecret: secret }, offline);
  const ids = addDemoProducts(t.shop);
  let srv: Awaited<ReturnType<typeof startServer>>;
  before(async () => (srv = await startServer(t.shop)));
  after(() => srv.close());

  const send = (event: object, key = secret) => {
    const body = JSON.stringify(event);
    const ts = Math.floor(Date.now() / 1000);
    const sig = crypto.createHmac('sha256', key).update(`${ts}.${body}`).digest('hex');
    return fetch(`${srv.base}/stripe/webhook`, { method: 'POST', body, headers: { 'Stripe-Signature': `t=${ts},v1=${sig}`, 'Content-Type': 'application/json' } });
  };

  it('marks the order paid on checkout.session.completed', async () => {
    const order = placeOrder(t.shop, new Map([[ids.pot, 1]]), CUSTOMER);
    setPaymentRef(t.shop, order.id, 'cs_paid');
    const forged = await send({ type: 'checkout.session.completed', data: { object: { object: 'checkout.session', id: 'cs_paid', payment_status: 'paid' } } }, 'whsec_wrong');
    assert.equal(forged.status, 400);
    assert.equal(orderById(t.shop, order.id)!.status, 'pending');

    const ok = await send({ type: 'checkout.session.completed', data: { object: { object: 'checkout.session', id: 'cs_paid', payment_status: 'paid' } } });
    assert.equal(ok.status, 200);
    assert.equal(orderById(t.shop, order.id)!.status, 'paid');
  });

  it('cancels the order and gives stock back on checkout.session.expired', async () => {
    const before = stockOf(t.shop, ids.tea50);
    const order = placeOrder(t.shop, new Map([[ids.tea50, 2]]), CUSTOMER);
    setPaymentRef(t.shop, order.id, 'cs_expired');
    const r = await send({ type: 'checkout.session.expired', data: { object: { object: 'checkout.session', id: 'cs_expired' } } });
    assert.equal(r.status, 200);
    assert.equal(orderById(t.shop, order.id)!.status, 'cancelled');
    assert.equal(stockOf(t.shop, ids.tea50), before);
  });

  it('sends the customer to Stripe at checkout', async () => {
    const c = srv.client();
    await c.post('/basket/add', { variant: String(ids.tea50), qty: '1' });
    const r = await c.post('/checkout', CUSTOMER);
    assert.equal(r.status, 303);
    assert.equal(r.location, 'https://checkout.stripe.com/test');
    assert.match((await srv.client().get('/pay/test/x')).text, /We cannot find this page/, 'no test payment page with Stripe');
  });
});
