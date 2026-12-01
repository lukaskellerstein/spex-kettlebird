import type { Mail } from './mail.ts';
import type { Order } from './orders.ts';
import { t } from './texts.ts';

/**
 * The sender of the mails, until the owners set their own address in the back office
 * (spec 004). The ".invalid" domain can never reach anybody (spec 002, Decisions).
 */
export const MAIL_FROM = 'Kettlebird <obchod@kettlebird.invalid>';

/** The mail that confirms a paid order: number, items, shipping, total and address. */
export function confirmationMail(order: Order & { number: string }): Mail {
  const m = t.mail;
  const text = [
    m.greeting,
    '',
    m.intro,
    '',
    t.orderNumber(order.number),
    '',
    m.items,
    ...order.items.map((i) => `- ${m.line(i.name, i.quantity, i.price)}`),
    '',
    `${t.subtotal}: ${t.price(order.subtotal)}`,
    `${t.shipping}: ${t.price(order.shipping)}`,
    `${m.total}: ${t.price(order.total)}`,
    '',
    m.address,
    order.name,
    order.street,
    `${order.postalCode} ${order.city}`,
    '',
    m.closing,
    '',
    t.storeName,
    '',
  ].join('\n');
  return { from: MAIL_FROM, to: order.email, subject: m.subject(order.number), text };
}
