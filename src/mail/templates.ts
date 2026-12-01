import type { Config } from '../config.ts';
import { formatCzk, formatDateTime, itemLabel } from '../format.ts';
import type { Order, OrderItem } from '../orders.ts';
import type { Email } from './mailer.ts';

function itemLines(items: OrderItem[]): string {
  return items
    .map((i) => `  ${i.quantity}× ${itemLabel(i.productName, i.sizeGrams)} — ${formatCzk(i.unitPrice * i.quantity)}`)
    .join('\n');
}

function address(order: Order): string {
  const c = order.customer;
  return [c.name, c.street, `${c.postalCode} ${c.city}`, 'Česká republika'].map((l) => `  ${l}`).join('\n');
}

function summary(order: Order, items: OrderItem[]): string {
  return [
    `Objednávka: ${order.number}`,
    `Datum: ${formatDateTime(order.createdAt)}`,
    '',
    'Zboží:',
    itemLines(items),
    '',
    `Zboží celkem: ${formatCzk(order.itemsTotal)}`,
    `Doprava: ${formatCzk(order.shipping)}`,
    `Celkem: ${formatCzk(order.total)}`,
    '',
    'Doručovací adresa:',
    address(order),
  ].join('\n');
}

export function orderConfirmationEmail(order: Order, items: OrderItem[], config: Config): Email {
  return {
    to: order.customer.email,
    tag: `confirmation-${order.number}`,
    subject: `Potvrzení objednávky ${order.number} – ${config.shopName}`,
    text: [
      'Dobrý den,',
      '',
      `děkujeme za Vaši objednávku. Platbu ${formatCzk(order.total)} jsme přijali.`,
      'Zboží zabalíme a pošleme. Až zásilku odešleme, napíšeme Vám.',
      '',
      summary(order, items),
      '',
      `Stav objednávky: ${config.baseUrl}/objednavka/${order.publicToken}`,
      '',
      'S pozdravem',
      config.shopName,
      config.shopEmail,
    ].join('\n'),
  };
}

export function newOrderForShopEmail(order: Order, items: OrderItem[], config: Config): Email {
  return {
    to: config.shopEmail,
    tag: `new-order-${order.number}`,
    subject: `Nová objednávka ${order.number} (${formatCzk(order.total)})`,
    text: [
      `Nová zaplacená objednávka ${order.number}.`,
      '',
      summary(order, items),
      `  E-mail: ${order.customer.email}`,
      '',
      ...(order.attention ? [`POZOR: ${order.attention}`, ''] : []),
      `Detail: ${config.baseUrl}/admin/orders/${order.id}`,
    ].join('\n'),
  };
}

export function orderShippedEmail(order: Order, items: OrderItem[], config: Config): Email {
  return {
    to: order.customer.email,
    tag: `shipped-${order.number}`,
    subject: `Objednávka ${order.number} je na cestě – ${config.shopName}`,
    text: [
      'Dobrý den,',
      '',
      `Vaši objednávku ${order.number} jsme dnes odeslali.`,
      '',
      'Zboží:',
      itemLines(items),
      '',
      'Doručovací adresa:',
      address(order),
      '',
      'Děkujeme a přejeme dobrý čaj.',
      '',
      'S pozdravem',
      config.shopName,
      config.shopEmail,
    ].join('\n'),
  };
}
