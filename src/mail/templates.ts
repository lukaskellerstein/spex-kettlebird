import type { Config } from '../config.ts';
import { formatCzk, formatDateTime, itemLabel } from '../format.ts';
import { docAsText, sellerLine, termsDoc, TERMS_VERSION, WITHDRAWAL_DAYS, czDate } from '../legal.ts';
import type { Order, OrderItem } from '../orders.ts';
import { oneLine, returnAddressOf, type Seller } from '../seller.ts';
import { formatShipping } from '../shipping.ts';
import type { Withdrawal } from '../withdrawals.ts';
import type { Email } from './mailer.ts';

/** The signature of every customer email: who sells, as the law asks. */
function signature(config: Config, seller: Seller): string[] {
  return ['S pozdravem', config.shopName, config.shopEmail, '', `Prodávající: ${sellerLine(seller)}`];
}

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
    `Doprava: ${formatShipping(order.shipping)}`,
    `Celkem: ${formatCzk(order.total)}`,
    '',
    'Doručovací adresa:',
    address(order),
  ].join('\n');
}

export function orderConfirmationEmail(order: Order, items: OrderItem[], config: Config, seller: Seller): Email {
  const version = order.termsVersion ?? TERMS_VERSION;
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
      `Obchodní podmínky ze dne ${czDate(version)}, se kterými jste souhlasili, posíláme v příloze.`,
      `Od smlouvy můžete odstoupit bez udání důvodu do ${WITHDRAWAL_DAYS} dnů od převzetí zboží.`,
      `Odstoupit od smlouvy zde: ${config.baseUrl}/odstoupeni?t=${order.publicToken}`,
      '',
      ...signature(config, seller),
    ].join('\n'),
    attachments: [{ filename: `obchodni-podminky-${version}.txt`, text: docAsText(termsDoc(seller, config)) }],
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

export function orderShippedEmail(order: Order, items: OrderItem[], config: Config, seller: Seller): Email {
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
      `Od smlouvy můžete odstoupit do ${WITHDRAWAL_DAYS} dnů od převzetí zboží: ${config.baseUrl}/odstoupeni?t=${order.publicToken}`,
      '',
      ...signature(config, seller),
    ].join('\n'),
  };
}

function withdrawalFacts(w: Withdrawal): string[] {
  return [
    `Objednávka: ${w.orderNumber}`,
    `Odstoupení přijato: ${formatDateTime(w.createdAt)}`,
    `Jméno: ${w.name}`,
    `E-mail: ${w.email}`,
    `Vracené zboží: ${w.itemsNote || 'celá objednávka'}`,
  ];
}

/** The receipt that the law asks for: what the customer sent, and when, without delay. */
export function withdrawalReceivedEmail(w: Withdrawal, order: Order, config: Config, seller: Seller): Email {
  return {
    to: order.customer.email,
    tag: `withdrawal-${order.number}`,
    subject: `Potvrzení odstoupení od smlouvy – objednávka ${order.number}`,
    text: [
      'Dobrý den,',
      '',
      'potvrzujeme, že jsme přijali Vaše odstoupení od smlouvy:',
      '',
      ...withdrawalFacts(w).map((l) => `  ${l}`),
      '',
      'Co bude dál:',
      `1. Zboží nám pošlete do ${WITHDRAWAL_DAYS} dnů na adresu:`,
      `   ${oneLine(returnAddressOf(seller)) || config.shopEmail}`,
      '   Zboží prosím neposílejte na dobírku. Náklady na vrácení platíte Vy.',
      `2. Peníze (${formatCzk(order.total)} za celou objednávku${order.shipping ? ', včetně dopravy' : ''}) vrátíme do ${WITHDRAWAL_DAYS} dnů od odstoupení,`,
      '   stejným způsobem, jakým jste platili. Nejdříve ale potom, co zboží dostaneme zpět',
      '   nebo co nám pošlete doklad o jeho odeslání.',
      '',
      ...signature(config, seller),
    ].join('\n'),
  };
}

export function withdrawalForShopEmail(w: Withdrawal, order: Order, config: Config): Email {
  return {
    to: config.shopEmail,
    tag: `withdrawal-shop-${order.number}`,
    subject: `Odstoupení od smlouvy – ${order.number} (${formatCzk(order.total)})`,
    text: [
      `Zákazník odstoupil od smlouvy u objednávky ${order.number}.`,
      '',
      ...withdrawalFacts(w),
      '',
      'Až dorazí zboží (nebo doklad o odeslání), vraťte peníze do 14 dnů od odstoupení,',
      'a pak to v administraci označte jako vyřízené.',
      '',
      `Detail: ${config.baseUrl}/admin/orders/${order.id}`,
    ].join('\n'),
  };
}
