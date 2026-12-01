import type { Mail } from './mail.ts';
import type { Order } from './orders.ts';
import { MAIL_ADDRESS_START } from './settings.ts';
import { t } from './texts.ts';

/** The From header for a sender address, for example "Kettlebird <obchod@kettlebird.cz>". */
export function senderOf(address: string): string {
  return `${t.storeName} <${address}>`;
}

/**
 * The sender of the mails, until the owners set their own address in the back office
 * (spec 004). The ".invalid" domain can never reach anybody (spec 002, D12).
 */
export const MAIL_FROM = senderOf(MAIL_ADDRESS_START);

/**
 * The mail that confirms a paid order: number, items, shipping, total and address.
 * `from` is the sender from the settings, read just before the mail is sent.
 */
export function confirmationMail(order: Order & { number: string }, from = MAIL_FROM): Mail {
  const m = t.mail;
  const text = [
    m.greeting,
    '',
    m.intro,
    '',
    t.orderNumber(order.number),
    '',
    m.items,
    ...order.items.map((i) => `- ${m.line(t.sizedName(i.name, i.grams), i.quantity, i.price)}`),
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
  return { from, to: order.email, subject: m.subject(order.number), text };
}
