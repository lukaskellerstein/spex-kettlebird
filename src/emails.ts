// The texts of the emails. Plain text: every mail program shows it well.

import type { Config } from './config.ts';
import type { Formatter } from './format.ts';
import { itemName, orderNumber } from './format.ts';
import type { Order, OrderItem } from './orders.ts';

interface Email {
  subject: string;
  body: string;
}

function itemsBlock(order: Order, items: OrderItem[], fmt: Formatter): string {
  const lines = items.map(
    (i) => `  ${i.quantity} x ${itemName(i.product_name, i.size_grams)}  ${fmt.money(i.unit_price * i.quantity)}`,
  );
  lines.push('');
  lines.push(`  Items:     ${fmt.money(order.subtotal)}`);
  lines.push(`  Shipping:  ${order.shipping ? fmt.money(order.shipping) : 'free'}`);
  lines.push(`  Total:     ${fmt.money(order.total)} (VAT included)`);
  return lines.join('\n');
}

function addressBlock(order: Order, fmt: Formatter): string {
  return [order.name, order.address1, order.address2, `${order.postcode} ${order.city}`, fmt.countryName]
    .filter(Boolean)
    .map((l) => `  ${l}`)
    .join('\n');
}

export function confirmationEmail(order: Order, items: OrderItem[], fmt: Formatter, config: Config): Email {
  return {
    subject: `Your ${config.shopName} order ${orderNumber(order.id)}`,
    body: `Hello ${order.name},

thank you for your order. We received your payment.

Order ${orderNumber(order.id)}

${itemsBlock(order, items, fmt)}

We will ship it to:

${addressBlock(order, fmt)}

We send you another email when the parcel is on its way.
You can see your order here: ${config.baseUrl}/order/${order.token}

If you have a question, just reply to this email.

${config.shopName}
`,
  };
}

export function newOrderAlert(order: Order, items: OrderItem[], fmt: Formatter, config: Config): Email {
  return {
    subject: `New order ${orderNumber(order.id)}: ${fmt.money(order.total)}`,
    body: `A new order is paid and waits for shipping.

Order ${orderNumber(order.id)} from ${order.name} <${order.email}>

${itemsBlock(order, items, fmt)}

Ship to:

${addressBlock(order, fmt)}
${order.phone ? `  Phone: ${order.phone}\n` : ''}${order.note ? `\nNote from the customer:\n  ${order.note}\n` : ''}${order.problem ? `\nPROBLEM: ${order.problem}\n` : ''}
Open it in the back office: ${config.baseUrl}/admin/orders/${order.id}
`,
  };
}

export function shippedEmail(order: Order, items: OrderItem[], fmt: Formatter, config: Config): Email {
  return {
    subject: `Your ${config.shopName} order ${orderNumber(order.id)} is on its way`,
    body: `Hello ${order.name},

your order ${orderNumber(order.id)} left our shop today.
${order.tracking ? `\nTracking: ${order.tracking}\n` : ''}
${itemsBlock(order, items, fmt)}

Enjoy your tea!

${config.shopName}
`,
  };
}

export function refundedEmail(order: Order, items: OrderItem[], fmt: Formatter, config: Config): Email {
  return {
    subject: `Your ${config.shopName} order ${orderNumber(order.id)} is cancelled`,
    body: `Hello ${order.name},

your order ${orderNumber(order.id)} is cancelled. We did not ship it.
We gave back the full amount: ${fmt.money(order.total)}.

${itemsBlock(order, items, fmt)}

The money goes back the way you paid. Your bank can take
5 to 10 working days to show it.

If you have a question, just reply to this email.

${config.shopName}
`,
  };
}
