import crypto from 'node:crypto';
import { getPhoto, getProduct, getVariants, listProducts, sellableVariants } from '../catalog.ts';
import { HttpError, formString, htmlReply, redirect, type Ctx, type Reply, type Route } from '../http/router.ts';
import {
  getOrder,
  getOrderByCheckoutId,
  getOrderByPayment,
  getOrderByToken,
  getOrderItems,
  placeOrder,
  type Order,
} from '../orders.ts';
import { privacyDoc, termsDoc, TERMS_VERSION } from '../legal.ts';
import { getSeller } from '../seller.ts';
import { closeUnpaidOrder, sendWithdrawalEmails, startPayment, syncPayment, type Services } from '../services.ts';
import { createWithdrawal } from '../withdrawals.ts';
import type { ShopChrome } from '../views/layout.ts';
import {
  BASKET_COOKIE,
  MAX_QUANTITY,
  ORDER_COOKIE,
  basketCount,
  loadBasket,
  parseBasket,
  serializeBasket,
  type Basket,
  type BasketView,
} from './basket.ts';
import {
  legalPage,
  withdrawalConfirmPage,
  withdrawalDonePage,
  withdrawalFormPage,
  type WithdrawalValues,
} from './legal-views.ts';
import { basketPage, checkoutPage, homePage, orderPage, productPage, type CheckoutValues } from './views.ts';

const BASKET_MAX_AGE = 30 * 24 * 3600;

/** What this browser has: the basket, and the order it started and has not paid yet. */
type BasketState = { basket: Basket; unpaid: Order | null };

/** Paid or shipped: the order is placed, and its basket is done. */
const isPlaced = (order: Order) => order.status === 'paid' || order.status === 'shipped';

const newCheckoutId = () => crypto.randomBytes(16).toString('base64url');
const FORM_ID = /^[\w-]{16,64}$/;
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export const TERMS_NOT_ACCEPTED = 'Před objednáním prosím potvrďte, že souhlasíte s obchodními podmínkami.';

const MESSAGES: Record<string, string> = {
  pridano: 'Zboží je v košíku.',
  upraveno: 'Košík jsme upravili.',
  chyba: 'Platbu se nepodařilo spustit. Zkuste to prosím znovu.',
};

export function validateCustomer(values: CheckoutValues): { errors: string[]; postalCode: string } {
  const errors: string[] = [];
  if (values.name.length < 2) errors.push('Vyplňte prosím jméno a příjmení.');
  if (values.name.length > 100) errors.push('Jméno je příliš dlouhé.');
  if (!EMAIL.test(values.email) || values.email.length > 254) {
    errors.push('Zadejte prosím platný e-mail.');
  }
  if (!values.street || values.street.length > 120) errors.push('Vyplňte prosím ulici a číslo domu.');
  else if (!/\d/.test(values.street)) errors.push('K ulici připište prosím i číslo domu.');
  if (!values.city || values.city.length > 80) errors.push('Vyplňte prosím obec.');
  const psc = values.postalCode.replace(/\s/g, '');
  if (!/^\d{5}$/.test(psc)) errors.push('PSČ má pět číslic, například 110 00.');
  return { errors, postalCode: `${psc.slice(0, 3)} ${psc.slice(3)}` };
}

export function shopRoutes(s: Services): Route[] {
  /** The order is placed: the basket is done. */
  const finishBasket = (ctx: Ctx) => {
    ctx.clearCookie(BASKET_COOKIE);
    ctx.clearCookie(ORDER_COOKIE);
  };

  /**
   * Reads the basket, and the order that this browser started at checkout.
   * If that order is paid now, the basket is done. If it is cancelled, the
   * basket stays and the order is forgotten.
   */
  const basketOf = (ctx: Ctx): BasketState => {
    const token = ctx.cookies[ORDER_COOKIE];
    const order = token ? getOrderByToken(s.db, token) : null;
    if (order?.status === 'pending_payment') return { basket: parseBasket(ctx.cookies[BASKET_COOKIE]), unpaid: order };
    if (token) ctx.clearCookie(ORDER_COOKIE);
    if (order && isPlaced(order)) {
      finishBasket(ctx);
      return { basket: new Map(), unpaid: null };
    }
    return { basket: parseBasket(ctx.cookies[BASKET_COOKIE]), unpaid: null };
  };

  /** The basket against the database. Stock that the customer's own unpaid order holds counts as free. */
  const viewOf = (state: BasketState): BasketView => {
    const held = new Map<number, number>();
    if (state.unpaid) {
      for (const item of getOrderItems(s.db, state.unpaid.id)) {
        held.set(item.variantId, (held.get(item.variantId) ?? 0) + item.quantity);
      }
    }
    return loadBasket(s.db, state.basket, held);
  };

  const saveBasket = (ctx: Ctx, basket: Basket) => {
    if (basket.size === 0) ctx.clearCookie(BASKET_COOKIE);
    else ctx.setCookie(BASKET_COOKIE, serializeBasket(basket), { maxAgeSeconds: BASKET_MAX_AGE });
  };

  const rememberOrder = (ctx: Ctx, order: Order) =>
    ctx.setCookie(ORDER_COOKIE, order.publicToken, { maxAgeSeconds: BASKET_MAX_AGE });

  const chrome = (basket: Basket): ShopChrome => ({
    shopName: s.config.shopName,
    shopEmail: s.config.shopEmail,
    shippingPrice: s.config.shippingPrice,
    seller: getSeller(s.db),
    basketCount: basketCount(basket),
  });

  const withdrawalValues = (form: FormData): WithdrawalValues => ({
    orderNumber: formString(form, 'order_number'),
    name: formString(form, 'name'),
    email: formString(form, 'email'),
    itemsNote: formString(form, 'items_note').slice(0, 1000),
  });

  /**
   * Finds the paid order that a withdrawal is about. The number and the email
   * must both match, so the form sends nothing to a stranger's address, and
   * it does not tell which order numbers exist.
   */
  const findWithdrawalOrder = (v: WithdrawalValues): { order: Order } | { errors: string[] } => {
    const errors: string[] = [];
    const number = /^(?:KB-?)?0*(\d{1,9})$/i.exec(v.orderNumber.replace(/\s/g, ''));
    if (!number) errors.push('Číslo objednávky má tvar KB-00042. Najdete ho v potvrzovacím e-mailu.');
    if (v.name.length < 2 || v.name.length > 100) errors.push('Vyplňte prosím jméno a příjmení.');
    if (!EMAIL.test(v.email) || v.email.length > 254) errors.push('Zadejte prosím platný e-mail.');
    if (errors.length) return { errors };
    const order = getOrder(s.db, Number(number![1]));
    if (!order || order.customer.email.toLowerCase() !== v.email.toLowerCase()) {
      return {
        errors: [
          'Objednávku s tímto číslem a e-mailem jsme nenašli. Zadejte e-mail, na který přišlo potvrzení objednávky. ' +
            `Když to nepůjde, napište nám na ${s.config.shopEmail}. Odstoupení platí i e-mailem.`,
        ],
      };
    }
    if (order.status === 'pending_payment') {
      return { errors: [`Objednávka ${order.number} ještě není zaplacená, takže smlouva nevznikla. Když ji nezaplatíte, sama se zruší.`] };
    }
    if (order.status === 'cancelled') {
      return { errors: [`Objednávka ${order.number} je zrušená. Smlouva nevznikla a peníze jsme nepřijali.`] };
    }
    return { order };
  };

  const intParam = (value: string): number => {
    if (!/^\d{1,9}$/.test(value)) throw new HttpError(404, 'Stránka nenalezena.');
    return Number(value);
  };

  return [
    {
      method: 'GET',
      path: '/',
      handler: (ctx) => {
        const products = listProducts(s.db, { includeHidden: false }).filter((p) => sellableVariants(p).length > 0);
        return htmlReply(homePage(products, chrome(basketOf(ctx).basket)));
      },
    },
    {
      method: 'GET',
      path: '/zbozi/:id',
      handler: (ctx) => {
        const product = getProduct(s.db, intParam(ctx.params.id!));
        if (!product || !product.visible) throw new HttpError(404, 'Toto zboží jsme nenašli.');
        return htmlReply(productPage(product, chrome(basketOf(ctx).basket)));
      },
    },
    {
      method: 'GET',
      path: '/foto/:id',
      handler: (ctx): Reply => {
        const photo = getPhoto(s.db, intParam(ctx.params.id!));
        if (!photo) throw new HttpError(404, 'Fotka nenalezena.');
        // A new upload gets a new id, so the browser may keep a photo forever.
        return {
          status: 200,
          headers: { 'Content-Type': photo.mime, 'Cache-Control': 'public, max-age=31536000, immutable' },
          body: photo.data,
        };
      },
    },
    {
      method: 'POST',
      path: '/kosik/pridat',
      handler: async (ctx) => {
        const form = await ctx.body();
        const variantId = Number(formString(form, 'variant'));
        const quantity = Math.floor(Number(formString(form, 'quantity') || '1'));
        if (!Number.isInteger(variantId) || !Number.isInteger(quantity) || quantity < 1) {
          throw new HttpError(400, 'Neplatný počet kusů.');
        }
        const variant = getVariants(s.db, [variantId]).get(variantId);
        if (!variant || !variant.active || !variant.product.visible) {
          throw new HttpError(404, 'Toto zboží už neprodáváme.');
        }
        const { basket } = basketOf(ctx);
        basket.set(variantId, Math.min((basket.get(variantId) ?? 0) + quantity, MAX_QUANTITY));
        saveBasket(ctx, basket);
        return redirect('/kosik?zprava=pridano');
      },
    },
    {
      method: 'POST',
      path: '/kosik/upravit',
      handler: async (ctx) => {
        const form = await ctx.body();
        const variantId = Number(formString(form, 'variant'));
        const quantity = Math.floor(Number(formString(form, 'quantity')));
        if (!Number.isInteger(variantId) || !Number.isInteger(quantity) || quantity < 0) {
          throw new HttpError(400, 'Neplatný počet kusů.');
        }
        const { basket } = basketOf(ctx);
        if (quantity === 0) basket.delete(variantId);
        else if (basket.has(variantId)) basket.set(variantId, Math.min(quantity, MAX_QUANTITY));
        saveBasket(ctx, basket);
        return redirect('/kosik?zprava=upraveno');
      },
    },
    {
      method: 'GET',
      path: '/kosik',
      handler: (ctx) => {
        const state = basketOf(ctx);
        const message = MESSAGES[ctx.url.searchParams.get('zprava') ?? ''] ?? null;
        return htmlReply(
          basketPage(viewOf(state), s.config.shippingPrice, chrome(state.basket), message, state.unpaid),
        );
      },
    },
    {
      method: 'GET',
      path: '/pokladna',
      handler: (ctx) => {
        const state = basketOf(ctx);
        const view = viewOf(state);
        if (view.lines.length === 0 || view.hasProblems) return redirect('/kosik');
        const empty = { name: '', email: '', street: '', city: '', postalCode: '', terms: false };
        return htmlReply(
          checkoutPage(view, s.config.shippingPrice, empty, [], chrome(state.basket), newCheckoutId(), state.unpaid),
        );
      },
    },
    {
      method: 'POST',
      path: '/pokladna',
      handler: async (ctx) => {
        const form = await ctx.body();
        const rawId = formString(form, 'checkout_id');
        const checkoutId = /^[\w-]{16,64}$/.test(rawId) ? rawId : null;

        // The same form sent twice (double click, or Back and send again): go on with the first order.
        const goToOrder = (order: Order) => {
          if (isPlaced(order)) finishBasket(ctx);
          else if (order.status === 'pending_payment') rememberOrder(ctx, order);
          return redirect(
            order.status === 'pending_payment' && order.paymentUrl ? order.paymentUrl : `/objednavka/${order.publicToken}`,
          );
        };
        const first = checkoutId ? getOrderByCheckoutId(s.db, checkoutId) : null;
        if (first) return goToOrder(first);

        const state = basketOf(ctx);
        let unpaid = state.unpaid;
        const view = viewOf(state);
        if (view.lines.length === 0) return redirect('/kosik');

        const values: CheckoutValues = {
          name: formString(form, 'name'),
          email: formString(form, 'email'),
          street: formString(form, 'street'),
          city: formString(form, 'city'),
          postalCode: formString(form, 'postal_code'),
          terms: formString(form, 'terms') === '1',
        };
        const rawTotal = formString(form, 'expected_total');
        const expectedTotal = /^\d{1,10}$/.test(rawTotal) ? Number(rawTotal) : null;
        const { errors, postalCode } = validateCustomer(values);
        const showForm = (problems: string[]) =>
          htmlReply(
            checkoutPage(
              view,
              s.config.shippingPrice,
              values,
              problems,
              chrome(state.basket),
              checkoutId ?? newCheckoutId(),
              unpaid,
            ),
            422,
          );
        if (!values.terms) errors.push(TERMS_NOT_ACCEPTED);
        if (errors.length) return showForm(errors);

        // An earlier order from this browser still waits for payment. Close it first:
        // then it cannot be paid as well, and its stock is free for this order.
        if (unpaid) {
          try {
            await closeUnpaidOrder(s, unpaid, 'Nahradila ji novější objednávka.');
          } catch (err) {
            console.error(`Closing ${unpaid.number} before a new checkout failed:`, err);
            return showForm([
              `Objednávka ${unpaid.number} ještě čeká na platbu a teď nejde zrušit. ` +
                'Zaplaťte prosím tu, nebo to zkuste znovu za pár minut.',
            ]);
          }
          const earlier = getOrder(s.db, unpaid.id)!;
          // The provider says it was paid in the meantime. Do not take the money twice.
          if (isPlaced(earlier)) return goToOrder(earlier);
          unpaid = null;
        }

        const result = placeOrder(s.db, {
          lines: view.lines.map((l) => ({ variantId: l.variant.id, quantity: l.quantity })),
          customer: { ...values, postalCode },
          shipping: s.config.shippingPrice,
          paymentProvider: s.payments.name,
          checkoutId,
          expectedTotal,
          termsVersion: TERMS_VERSION,
        });
        if (!result.ok) return showForm(result.problems);
        if (result.duplicate) return goToOrder(result.order);

        let paymentUrl: string;
        try {
          paymentUrl = await startPayment(s, result.order);
        } catch (err) {
          console.error(`Payment start for ${result.order.number} failed:`, err);
          return redirect('/kosik?zprava=chyba');
        }
        // The basket stays until the order is paid.
        rememberOrder(ctx, result.order);
        return redirect(paymentUrl);
      },
    },
    {
      method: 'GET',
      path: '/objednavka/:token',
      handler: (ctx) => {
        const order = getOrderByToken(s.db, ctx.params.token!);
        if (!order) throw new HttpError(404, 'Objednávku jsme nenašli.');
        return htmlReply(orderPage(order, getOrderItems(s.db, order.id), chrome(basketOf(ctx).basket)));
      },
    },
    {
      // The payment provider sends the customer back here.
      method: 'GET',
      path: '/objednavka/:token/navrat',
      handler: async (ctx) => {
        let order = getOrderByToken(s.db, ctx.params.token!);
        if (!order) throw new HttpError(404, 'Objednávku jsme nenašli.');
        order = await syncPayment(s, order);
        // If this browser started the order and it is paid now, this empties the basket.
        const { basket } = basketOf(ctx);
        // The provider notification often arrives first and cancels the order before
        // the customer is back. So look at when it was cancelled, not who cancelled it.
        const cancelledRecently =
          order.status === 'cancelled' &&
          order.cancelledAt !== null &&
          Date.now() - Date.parse(order.cancelledAt) < 60 * 60_000;
        if (cancelledRecently && basket.size === 0) {
          // Payment failed and the basket is empty here (another browser, or emptied
          // meanwhile): fill it from the order, so a new try is one click.
          for (const item of getOrderItems(s.db, order.id)) basket.set(item.variantId, item.quantity);
          saveBasket(ctx, basket);
        }
        return redirect(`/objednavka/${order.publicToken}`);
      },
    },
    // -- Legal pages and the withdrawal form --------------------------------------
    {
      method: 'GET',
      path: '/obchodni-podminky',
      handler: (ctx) => {
        const c = chrome(basketOf(ctx).basket);
        return htmlReply(legalPage(termsDoc(c.seller, s.config), c));
      },
    },
    {
      method: 'GET',
      path: '/ochrana-osobnich-udaju',
      handler: (ctx) => {
        const c = chrome(basketOf(ctx).basket);
        return htmlReply(legalPage(privacyDoc(c.seller, s.config), c));
      },
    },
    {
      // "Odstoupit od smlouvy zde": the withdrawal function that EU law asks for (since 19 June 2026).
      method: 'GET',
      path: '/odstoupeni',
      handler: (ctx) => {
        const q = ctx.url.searchParams;
        const token = q.get('t');
        const order = token ? getOrderByToken(s.db, token) : null;
        const values: WithdrawalValues = order
          ? { orderNumber: order.number, name: order.customer.name, email: order.customer.email, itemsNote: '' }
          : {
              orderNumber: (q.get('objednavka') ?? '').slice(0, 20),
              name: (q.get('jmeno') ?? '').slice(0, 100),
              email: (q.get('email') ?? '').slice(0, 254),
              itemsNote: (q.get('zbozi') ?? '').slice(0, 1000),
            };
        return htmlReply(withdrawalFormPage(values, [], chrome(basketOf(ctx).basket)));
      },
    },
    {
      method: 'POST',
      path: '/odstoupeni',
      handler: async (ctx) => {
        const values = withdrawalValues(await ctx.body());
        const c = chrome(basketOf(ctx).basket);
        const found = findWithdrawalOrder(values);
        if ('errors' in found) return htmlReply(withdrawalFormPage(values, found.errors, c), 422);
        return htmlReply(withdrawalConfirmPage(values, found.order, newCheckoutId(), c));
      },
    },
    {
      method: 'POST',
      path: '/odstoupeni/potvrdit',
      handler: async (ctx) => {
        const form = await ctx.body();
        const values = withdrawalValues(form);
        const formId = formString(form, 'form_id');
        const c = chrome(basketOf(ctx).basket);
        if (!FORM_ID.test(formId)) throw new HttpError(400, 'Formulář je neúplný. Vyplňte ho prosím znovu.');
        // Never trust the hidden fields: check the order again.
        const found = findWithdrawalOrder(values);
        if ('errors' in found) return htmlReply(withdrawalFormPage(values, found.errors, c), 422);
        const { withdrawal, duplicate } = createWithdrawal(s.db, {
          formId,
          orderId: found.order.id,
          name: values.name,
          email: values.email,
          itemsNote: values.itemsNote.trim(),
        });
        if (!duplicate) await sendWithdrawalEmails(s, withdrawal);
        return htmlReply(withdrawalDonePage(withdrawal, c));
      },
    },
    {
      // The payment provider calls this in the background when a payment changes.
      method: 'POST',
      path: '/platba/notifikace',
      handler: async (ctx): Promise<Reply> => {
        const paymentId = s.payments.paymentIdFromNotification({
          url: ctx.url,
          headers: ctx.req.headers,
          rawBody: await ctx.rawBody(),
        });
        if (!paymentId) return { status: 400, body: 'bad notification' };
        const order = getOrderByPayment(s.db, s.payments.name, paymentId);
        if (!order) return { status: 404, body: 'unknown payment' };
        await syncPayment(s, order);
        return { status: 200, headers: { 'Content-Type': 'text/plain' }, body: 'OK' };
      },
    },
  ];
}
