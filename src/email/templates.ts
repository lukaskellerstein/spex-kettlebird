import type { Config } from "../config.ts";
import { itemName } from "../catalog.ts";
import { formatMoney } from "../lib/money.ts";
import type { Order } from "../orders.ts";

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

export function orderConfirmation(order: Order, config: Config): { subject: string; text: string } {
  return {
    subject: `${config.shopName}: order ${order.number} confirmed`,
    text: `Hello ${order.name},

thank you for your order. We have your payment, and we will pack your tea soon.

Order ${order.number}

${lines(order, config)}

We ship to:
${address(order, config)}

You can see your order here:
${config.baseUrl}/order/${order.token}

If something is wrong, just reply to this email.

${config.shopName}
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
