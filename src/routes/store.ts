// What customers see: catalog, basket, checkout, order status, and the
// address where Stripe reports payments.

import {
  BASKET_COOKIE,
  BASKET_MAX_AGE,
  type Basket,
  basketCount,
  CHECKOUT_COOKIE,
  MAX_QTY,
  parseBasket,
  priceBasket,
  serializeBasket,
} from '../basket.ts';
import { categories, photo, storeCatalog, storeProduct } from '../catalog.ts';
import type { Html } from '../html.ts';
import { type Ctx, cookie, field, intField, page, readBody, redirect, type Res, type Router, text } from '../http.ts';
import {
  abandonPayment,
  BasketChanged,
  cancelOrder,
  type Customer,
  markPaid,
  type Order,
  orderByPaymentRef,
  orderByToken,
  orderItems,
  placeOrder,
  setPaymentRef,
  syncPayment,
  validateCustomer,
} from '../orders.ts';
import { type FakeProvider, verifyStripeSignature } from '../payments.ts';
import type { Shop } from '../shop.ts';
import { storeLayout } from '../views/layout.ts';
import * as v from '../views/store.ts';

const NOTICES: Record<string, string> = {
  added: 'We added it to your basket.',
  cancelled: 'You cancelled the payment. Nothing was charged. Your basket is still here.',
};

export function storeRoutes(router: Router, shop: Shop): void {
  const { db, fmt, config } = shop;

  const secure = config.baseUrl.startsWith('https:');
  const saveBasket = (ctx: Ctx, basket: Basket): void => {
    ctx.setCookies.push(cookie(BASKET_COOKIE, serializeBasket(basket), { maxAge: basket.size ? BASKET_MAX_AGE : 0, secure }));
  };

  // The basket stays until its order is paid. CHECKOUT_COOKIE holds the token
  // of the order that the basket went to checkout as. Once that order is
  // settled, we forget the cookie, and if the order was paid, we empty the
  // basket. A visit to some other order page (the link in an old email) never
  // touches the basket. The work is done once per request: we take the
  // cookies out of ctx.cookies after we answer them.
  const forgetCheckout = (ctx: Ctx): void => {
    delete ctx.cookies[CHECKOUT_COOKIE];
    ctx.setCookies.push(cookie(CHECKOUT_COOKIE, '', { maxAge: 0, secure }));
  };
  /** The order that the basket waits on, if that order still waits for payment. */
  const openCheckout = (ctx: Ctx): Order | undefined => {
    const token = ctx.cookies[CHECKOUT_COOKIE];
    if (!token) return undefined;
    const order = orderByToken(shop, token);
    if (order?.status === 'pending') return order;
    forgetCheckout(ctx);
    // A refunded order was paid first, so its basket is done too.
    if (order && (order.status !== 'cancelled' || order.refunded_at)) {
      delete ctx.cookies[BASKET_COOKIE];
      saveBasket(ctx, new Map());
    }
    return undefined;
  };
  const basketOf = (ctx: Ctx): Basket => {
    openCheckout(ctx);
    return parseBasket(ctx.cookies[BASKET_COOKIE]);
  };
  // The customer is at the basket or the checkout, but their order still
  // waits for payment: they left the payment page (back button, another tab).
  // Close that payment, so that the reserved stock comes back and the basket
  // is whole again. Returns a redirect if the payment went through after all.
  const leavePayment = async (ctx: Ctx): Promise<Res | null> => {
    const order = openCheckout(ctx);
    if (!order) return null;
    try {
      const result = await abandonPayment(shop, order);
      if (result === 'paid') return redirect(`/order/${order.token}`);
      if (result === 'cancelled') forgetCheckout(ctx);
    } catch (err) {
      // The basket still works. The sweeper closes the payment later.
      console.error(`could not close the payment of order ${order.id}:`, err instanceof Error ? err.message : err);
    }
    return null;
  };
  const freeFrom = (): number => Number(db.setting('free_shipping_from')) || 0;

  const render = (ctx: Ctx, title: string, body: Html, status = 200, basket?: Basket): Res =>
    page(
      storeLayout({
        shopName: config.shopName,
        title,
        categories: categories(db),
        basketCount: basketCount(basket ?? basketOf(ctx)),
        countryName: fmt.countryName,
        body,
      }),
      status,
    );
  const notFound = (ctx: Ctx): Res => render(ctx, 'Not found', v.messagePage('Not found', 'We cannot find this page.'), 404);

  router.get('/', (ctx) => render(ctx, '', v.homePage(storeCatalog(db), fmt)));

  router.get('/p/:slug', (ctx) => {
    const p = storeProduct(db, ctx.params.slug!);
    return p ? render(ctx, p.name, v.productPage(p, fmt)) : notFound(ctx);
  });

  router.get('/info', (ctx) => render(ctx, 'About us', v.infoPage(db.setting('info_text'), config.shopName)));

  router.get('/photo/:id', (ctx) => {
    const id = Number(ctx.params.id);
    const p = Number.isSafeInteger(id) ? photo(db, id) : undefined;
    if (!p) return text('Not found', 404);
    // A photo never changes: a new upload gets a new id.
    return { status: 200, headers: { 'Content-Type': p.mime, 'Cache-Control': 'public, max-age=31536000, immutable' }, body: Buffer.from(p.data) };
  });

  // ---- Basket ----

  router.post('/basket/add', async (ctx) => {
    const form = await ctx.form();
    const variantId = intField(form, 'variant');
    const qty = Math.max(1, Math.min(intField(form, 'qty') ?? 1, MAX_QTY));
    const paid = await leavePayment(ctx);
    if (paid) return paid;
    const basket = basketOf(ctx);
    if (variantId === null || !priceBasket(db, new Map([[variantId, 1]])).lines.length) return redirect('/basket');
    basket.set(variantId, Math.min((basket.get(variantId) ?? 0) + qty, MAX_QTY));
    saveBasket(ctx, basket);
    return redirect('/basket?n=added');
  });

  router.get('/basket', async (ctx) => {
    const paid = await leavePayment(ctx);
    if (paid) return paid;
    const priced = priceBasket(db, basketOf(ctx));
    if (priced.dirty) saveBasket(ctx, priced.cleaned);
    const n = NOTICES[ctx.url.searchParams.get('n') ?? ''];
    const messages = [...(n && !priced.changes.length ? [n] : []), ...priced.changes];
    return render(ctx, 'Basket', v.basketPage(priced, fmt, freeFrom(), messages), 200, priced.cleaned);
  });

  router.post('/basket/update', async (ctx) => {
    const form = await ctx.form();
    const paid = await leavePayment(ctx);
    if (paid) return paid;
    const basket = basketOf(ctx);
    for (const id of [...basket.keys()]) {
      const qty = intField(form, `qty_${id}`);
      if (qty === null) continue;
      if (qty <= 0) basket.delete(id);
      else basket.set(id, Math.min(qty, MAX_QTY));
    }
    const remove = intField(form, 'remove');
    if (remove !== null) basket.delete(remove);
    saveBasket(ctx, basket);
    return redirect(form.get('go') === 'checkout' && basket.size ? '/checkout' : '/basket');
  });

  // ---- Checkout and payment ----

  router.get('/checkout', async (ctx) => {
    const paid = await leavePayment(ctx);
    if (paid) return paid;
    const priced = priceBasket(db, basketOf(ctx));
    if (priced.dirty) saveBasket(ctx, priced.cleaned);
    if (!priced.lines.length) return redirect('/basket');
    return render(ctx, 'Checkout', v.checkoutPage(priced, fmt, freeFrom(), undefined, {}, priced.changes), 200, priced.cleaned);
  });

  router.post('/checkout', async (ctx) => {
    const form = await ctx.form();
    const customer: Customer = {
      name: field(form, 'name', 100),
      email: field(form, 'email', 200),
      phone: field(form, 'phone', 40),
      address1: field(form, 'address1', 200),
      address2: field(form, 'address2', 200),
      city: field(form, 'city', 100),
      postcode: field(form, 'postcode', 20),
      note: field(form, 'note', 1000),
    };
    // A second try after the back button: give back the stock of the first try.
    const paid = await leavePayment(ctx);
    if (paid) return paid;
    const basket = basketOf(ctx);
    const again = (status: number, errors: Record<string, string>, messages: string[]): Res => {
      const priced = priceBasket(db, basket);
      if (priced.dirty) saveBasket(ctx, priced.cleaned);
      if (!priced.lines.length) return redirect('/basket');
      return render(ctx, 'Checkout', v.checkoutPage(priced, fmt, freeFrom(), customer, errors, messages), status, priced.cleaned);
    };

    const errors = validateCustomer(customer);
    if (Object.keys(errors).length) return again(400, errors, ['Please check the marked fields.']);

    let order;
    try {
      order = placeOrder(shop, basket, customer);
    } catch (err) {
      if (err instanceof BasketChanged) return again(409, {}, [...err.changes, 'Please check your order and try again.']);
      throw err;
    }

    try {
      const { url, ref } = await shop.payments.start(order, orderItems(shop, order.id));
      setPaymentRef(shop, order.id, ref);
      ctx.setCookies.push(cookie(CHECKOUT_COOKIE, order.token, { maxAge: BASKET_MAX_AGE, secure }));
      return redirect(url);
    } catch (err) {
      console.error(`payment start failed for order ${order.id}:`, err instanceof Error ? err.message : err);
      cancelOrder(shop, order.id);
      return again(502, {}, ['We could not open the payment page. Nothing was charged. Please try again in a minute.']);
    }
  });

  router.get('/order/:token', async (ctx) => {
    let order = orderByToken(shop, ctx.params.token!);
    if (!order) return notFound(ctx);
    const sessionId = ctx.url.searchParams.get('session_id');
    if (order.status === 'pending' && sessionId && sessionId === order.payment_ref) {
      // Back from Stripe. Ask Stripe at once, in case its webhook is slow.
      try {
        await syncPayment(shop, order);
        order = orderByToken(shop, ctx.params.token!)!;
      } catch (err) {
        console.error(`payment check failed for order ${order.id}:`, err instanceof Error ? err.message : err);
      }
    }
    // Empties the basket only if this is the order that the basket went to checkout as.
    openCheckout(ctx);
    return render(ctx, 'Your order', v.orderPage(order, orderItems(shop, order.id), fmt));
  });

  router.get('/checkout/cancelled/:token', async (ctx) => {
    const order = orderByToken(shop, ctx.params.token!);
    if (!order) return notFound(ctx);
    const result = await abandonPayment(shop, order);
    return redirect(result === 'cancelled' ? '/basket?n=cancelled' : `/order/${order.token}`);
  });

  if (shop.payments.name === 'fake') {
    const fake = shop.payments as FakeProvider;
    router.get('/pay/test/:token', (ctx) => {
      const order = orderByToken(shop, ctx.params.token!);
      if (!order) return notFound(ctx);
      if (order.status !== 'pending') return redirect(`/order/${order.token}`);
      return render(ctx, 'Test payment', v.fakePayPage(order, fmt));
    });
    router.post('/pay/test/:token', async (ctx) => {
      const order = orderByToken(shop, ctx.params.token!);
      if (!order) return notFound(ctx);
      const form = await ctx.form();
      if (form.get('action') === 'pay' && order.status === 'pending' && order.payment_ref) {
        fake.setState(order.payment_ref, 'paid');
        markPaid(shop, order.id);
        return redirect(`/order/${order.token}`);
      }
      await abandonPayment(shop, order);
      return redirect('/basket?n=cancelled');
    });
  }

  // Stripe calls this address when a payment succeeds, fails or expires.
  router.post('/stripe/webhook', async (ctx) => {
    const body = await readBody(ctx.req, 1024 * 1024);
    const signature = ctx.req.headers['stripe-signature'];
    if (!verifyStripeSignature(body, typeof signature === 'string' ? signature : undefined, config.stripeWebhookSecret)) {
      return text('bad signature', 400);
    }
    const event = JSON.parse(body.toString('utf8')) as { type?: string; data?: { object?: Record<string, any> } };
    const session = event.data?.object;
    if (!session || session.object !== 'checkout.session' || typeof session.id !== 'string') return text('ignored');
    const order = orderByPaymentRef(shop, session.id);
    if (!order) return text('unknown session');
    switch (event.type) {
      case 'checkout.session.completed':
        if (session.payment_status === 'paid') markPaid(shop, order.id);
        break;
      case 'checkout.session.async_payment_succeeded':
        markPaid(shop, order.id);
        break;
      case 'checkout.session.expired':
      case 'checkout.session.async_payment_failed':
        cancelOrder(shop, order.id);
        break;
    }
    return text('ok');
  });
}
