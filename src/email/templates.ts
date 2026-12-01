import type { Config } from "../config.ts";
import { itemName } from "../catalog.ts";
import { formatMoney } from "../lib/money.ts";
import { trackingLink, type Order } from "../orders.ts";

function lines(order: Order, config: Config): string {
  const m = (c: number) => formatMoney(c, { currency: order.currency, locale: config.locale });
  const rows = order.lines.map((l) => `  ${l.quantity} x ${itemName(l.productName, l.sizeGrams)}  ${m(l.lineTotalCents)}`);
  return [
    ...rows,
    "",
    `  Subtotal  ${m(order.subtotalCents)}`,
    `  Shipping  ${order.shippingCents === 0 ? "free" : m(order.shippingCents)}`,
    `  Total     ${m(order.totalCents)}`,
  ].join("\n");
}

function address(order: Order, config: Config): string {
  return [order.name, order.addressLine1, order.addressLine2, `${order.postalCode} ${order.city}`, config.country]
    .filter(Boolean)
    .map((l) => `  ${l}`)
    .join("\n");
}

/** What the owners wrote in the back office, for the confirmation email. */
export type LegalTexts = {
  /** The VAT sentence, or null when the owners have not chosen yet. */
  vatNote: string | null;
  /** The text of the Returns page. Empty when it is not written yet. */
  returnsText: string;
};

export function orderConfirmation(order: Order, config: Config, legal: LegalTexts): { subject: string; text: string } {
  // The law asks us to give the customer the return rules in a form they can
  // keep. An email is such a form, so the whole Returns text goes in.
  const returns = legal.returnsText
    ? `

Returns
-------

${legal.returnsText}`
    : "";
  return {
    subject: `${config.shopName}: order ${order.number} confirmed`,
    text: `Hello ${order.name},

thank you for your order. We have your payment, and we will pack your tea soon.

Order ${order.number}

${lines(order, config)}${legal.vatNote ? `\n\n  ${legal.vatNote}` : ""}

We ship to:
${address(order, config)}

You can see your order here:
${config.baseUrl}/order/${order.token}

If something is wrong, just reply to this email.

${config.shopName}${returns}

Terms of sale: ${config.baseUrl}/terms
Privacy: ${config.baseUrl}/privacy
`,
  };
}

export function shopNotice(order: Order, config: Config): { subject: string; text: string } {
  return {
    subject: `New order ${order.number} (${formatMoney(order.totalCents, { currency: order.currency, locale: config.locale })})`,
    text: `A new order is paid and waiting to ship.

${lines(order, config)}

Ship to:
${address(order, config)}
Email: ${order.email}${order.phone ? `\nPhone: ${order.phone}` : ""}${order.note ? `\n\nNote from the customer:\n${order.note}` : ""}

Open it in the back office:
${config.baseUrl}/admin/orders/${order.id}
`,
  };
}

/** The carrier's tracking, as a paragraph of the email. Empty when there is none. */
function tracking(order: Order): string {
  if (!order.tracking) return "";
  return trackingLink(order.tracking)
    ? `\nFollow your parcel here:\n${order.tracking}\n`
    : `\nYour tracking number: ${order.tracking}\n`;
}

/** We packed the order and gave it to the carrier. */
export function orderShipped(order: Order, config: Config): { subject: string; text: string } {
  return {
    subject: `${config.shopName}: order ${order.number} is on its way`,
    text: `Hello ${order.name},

your order ${order.number} is packed and on its way to you.
${tracking(order)}
${lines(order, config)}

We sent it to:
${address(order, config)}

You can see your order here:
${config.baseUrl}/order/${order.token}

If something is wrong, just reply to this email.

${config.shopName}
`,
  };
}

/**
 * The owners added or changed the tracking after the order shipped.
 * Only for an order that has tracking now.
 */
export function trackingChanged(order: Order, config: Config, hadTracking: boolean): { subject: string; text: string } {
  const why = hadTracking
    ? "The tracking for it changed. Please use this one, not the one from before."
    : "Here is how to follow it.";
  return {
    subject: `${config.shopName}: tracking for order ${order.number}`,
    text: `Hello ${order.name},

your order ${order.number} is on its way. ${why}
${tracking(order)}
You can see your order here:
${config.baseUrl}/order/${order.token}

If something is wrong, just reply to this email.

${config.shopName}
`,
  };
}

/** We cancelled a paid order and gave the money back. */
export function orderCancelled(order: Order, config: Config): { subject: string; text: string } {
  const m = (c: number) => formatMoney(c, { currency: order.currency, locale: config.locale });
  return {
    subject: `${config.shopName}: order ${order.number} cancelled`,
    text: `Hello ${order.name},

we cancelled your order ${order.number}, and we sent ${m(order.refundedCents ?? order.totalCents)} back to the card or account that you paid with. It can take a few days until you see the money.

${lines(order, config)}

If you did not ask for this, or if something is wrong, just reply to this email.

${config.shopName}
`,
  };
}

/** For the shop: a refund that the payment service accepted first failed later. */
export function refundFailedNotice(
  f: { ref: string; amountCents: number; currency: string; provider: string; why: string; todo: string },
  order: Order | null,
  config: Config,
): { subject: string; text: string } {
  const amount = formatMoney(f.amountCents, { currency: f.currency, locale: config.locale });
  const what = order
    ? `the money for order ${order.number} back to ${order.name} (${order.email})`
    : "money back for a payment that the store does not know, for example one you refunded by hand";
  return {
    subject: `Refund failed: ${order ? `order ${order.number}` : f.ref} (${amount})`,
    text: `${f.provider} could not give ${what}.

  Refund  ${f.ref}
  Amount  ${amount}
  Why     ${f.why}

${f.todo}

${order ? `Open the order in the back office:\n${config.baseUrl}/admin/orders/${order.id}` : "Look for the refund in the Stripe dashboard."}
`,
  };
}
