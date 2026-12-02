import { config } from "./config.ts";
import { formatCzk } from "./html.ts";
import type { Email } from "./mail.ts";
import type { OrderDetail } from "./orders.ts";

/** The confirmation of a paid order: plain text, English (spec 004, D2). */
export function buildConfirmation(order: OrderDetail): Email {
  const lines = order.lines.map(
    (l) => `- ${l.quantity} x ${l.name}${l.grams ? ` (${l.grams} g)` : ""}, ${formatCzk(l.priceHellers)} each = ${formatCzk(l.priceHellers * l.quantity)}`,
  );
  const body = [
    `Hello ${order.name},`,
    "",
    `Thank you for your order. We received it and your payment went through. Your order number is ${order.id}.`,
    "",
    "Your order:",
    ...lines,
    "",
    `Items: ${formatCzk(order.itemsHellers)}`,
    `Shipping: ${formatCzk(order.shippingHellers)}`,
    `Total: ${formatCzk(order.totalHellers)} (${config.currency}, VAT included)`,
    "",
    "We ship to:",
    order.name,
    order.street,
    `${order.postcode} ${order.city}`,
    order.country,
    "",
    "Kettlebird",
  ].join("\n");
  return { to: order.email, subject: `Your Kettlebird order ${order.id}`, body };
}
