import { randomBytes } from 'node:crypto';
import type { DatabaseSync } from 'node:sqlite';
import { canCheckOut, priceBasket, type Basket, type PricedBasket } from './basket.ts';
import { listProducts } from './catalog.ts';
import { shipping, store } from './config.ts';
import { transaction } from './db.ts';

/**
 * What the visitor gives at the checkout. There is no account: the order
 * keeps these, and nothing else knows the visitor. The country is not here,
 * because the store ships only inside its own country (store.country).
 */
export type Customer = {
  name: string;
  email: string;
  street: string;
  city: string;
  postalCode: string;
};

export type CustomerField = keyof Customer;

export type CustomerErrors = Partial<Record<CustomerField, string>>;

/** The checkout form fields, in the order the visitor sees them, with the most each one takes. */
export const CUSTOMER_FIELDS: readonly { field: CustomerField; maxLength: number }[] = [
  { field: 'name', maxLength: 100 },
  { field: 'email', maxLength: 254 },
  { field: 'street', maxLength: 100 },
  { field: 'city', maxLength: 100 },
  { field: 'postalCode', maxLength: 10 },
];

const MISSING: Record<CustomerField, string> = {
  name: 'Please give your name.',
  email: 'Please give your email address.',
  street: 'Please give the street and the house number.',
  city: 'Please give the town or city.',
  postalCode: 'Please give the postal code.',
};

/** Only the form of an address: something@domain.tld. The confirmation email (005) shows if it arrives. */
const EMAIL = /^[^\s@]+@[^\s@.]+(\.[^\s@.]+)+$/u;

/**
 * A Czech postal code (PSČ): 5 digits, written "110 00", from 100 00 to
 * 799 99. Slovak codes start with 0, 8 or 9, so they do not pass.
 */
const POSTAL_CODE = /^([1-7]\d{2}) ?(\d{2})$/u;

/** One line of text: every run of white space becomes one space, and control characters go. */
function oneLine(value: string | null): string {
  return (value ?? '').replace(/\s+/gu, ' ').replace(/\p{Cc}/gu, '').trim();
}

/**
 * Reads the checkout form. Gives back the cleaned values, so the form can
 * show them again, and a message for each field that is not right. No
 * messages means the values are a good Customer.
 */
export function readCustomer(form: URLSearchParams): { values: Customer; errors: CustomerErrors } {
  const values: Customer = { name: '', email: '', street: '', city: '', postalCode: '' };
  const errors: CustomerErrors = {};

  for (const { field, maxLength } of CUSTOMER_FIELDS) {
    const value = oneLine(form.get(field));
    values[field] = value;
    if (value === '') errors[field] = MISSING[field];
    else if (value.length > maxLength) errors[field] = `Please use at most ${maxLength} characters.`;
  }

  if (!errors.email && !EMAIL.test(values.email)) {
    errors.email = 'This does not look like an email address. Please check it, for example jana@example.cz.';
  }

  if (!errors.postalCode) {
    const match = POSTAL_CODE.exec(values.postalCode);
    if (match) values.postalCode = `${match[1]} ${match[2]}`;
    else errors.postalCode = 'We ship only inside Czechia. A Czech postal code has 5 digits, for example 110 00.';
  }

  return { values, errors };
}

export function hasErrors(errors: CustomerErrors): boolean {
  return Object.keys(errors).length > 0;
}

/** All amounts in hundredths. */
export type OrderTotals = { items: number; shipping: number; total: number };

/** The items, one flat shipping charge for the whole order, and the sum of the two. */
export function orderTotals(basket: PricedBasket): OrderTotals {
  return { items: basket.total, shipping: shipping.flatCents, total: basket.total + shipping.flatCents };
}

export type OrderLine = {
  productId: number;
  /** The name and the price on the day of the order. */
  name: string;
  priceCents: number;
  quantity: number;
};

export type Order = {
  /** The order number for people: on the order page, and later in the back office. */
  id: number;
  /** The secret part of the order page address. */
  token: string;
  /** ISO 8601, UTC. */
  createdAt: string;
  customer: Customer;
  /** ISO 3166 code, for example "CZ". */
  country: string;
  lines: OrderLine[];
  itemsCents: number;
  shippingCents: number;
  totalCents: number;
};

/**
 * Why an order was not placed:
 * - `empty`: nothing left in the basket that the store still sells.
 * - `stock`: a line is out of stock now, or above the stock.
 * - `total`: the total is not the one the visitor saw.
 */
export type PlaceOrderResult =
  | { ok: true; order: { id: number; token: string } }
  | { ok: false; reason: 'empty' | 'stock' | 'total' };

/**
 * A long random text for the order page address, so nobody can guess the
 * page of another order: 16 random bytes, 22 characters.
 */
function newToken(): string {
  return randomBytes(16).toString('base64url');
}

/**
 * Places an order in one transaction. It prices the basket again from the
 * database, so the stock and the prices are the ones of this moment. If the
 * basket is short of stock, or the total is not `expectedTotal`, nothing is
 * saved. Else it saves the order and its lines, and takes the amounts off the
 * stock, so the next visitor sees what is left.
 */
export function placeOrder(
  db: DatabaseSync,
  basket: Basket,
  customer: Customer,
  expectedTotal: number,
  now: Date = new Date(),
): PlaceOrderResult {
  return transaction(db, (): PlaceOrderResult => {
    const priced = priceBasket(basket, listProducts(db));
    if (priced.lines.length === 0) return { ok: false, reason: 'empty' };
    if (!canCheckOut(priced)) return { ok: false, reason: 'stock' };
    const totals = orderTotals(priced);
    if (totals.total !== expectedTotal) return { ok: false, reason: 'total' };

    const token = newToken();
    const { lastInsertRowid } = db
      .prepare(
        `INSERT INTO orders (token, created_at, name, email, street, city, postal_code, country,
                             items_cents, shipping_cents, total_cents)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        token,
        now.toISOString(),
        customer.name,
        customer.email,
        customer.street,
        customer.city,
        customer.postalCode,
        store.country,
        totals.items,
        totals.shipping,
        totals.total,
      );
    const id = Number(lastInsertRowid);

    const addLine = db.prepare(
      'INSERT INTO order_lines (order_id, product_id, name, price_cents, quantity) VALUES (?, ?, ?, ?, ?)',
    );
    const takeStock = db.prepare('UPDATE products SET stock = stock - ? WHERE id = ? AND stock >= ?');
    for (const { product, quantity } of priced.lines) {
      addLine.run(id, product.id, product.name, product.priceCents, quantity);
      // The transaction holds the write lock, so the stock cannot change since the read above.
      if (takeStock.run(quantity, product.id, quantity).changes !== 1) {
        throw new Error(`The stock of product ${product.id} changed during an order.`);
      }
    }
    return { ok: true, order: { id, token } };
  });
}

type OrderRow = {
  id: number;
  token: string;
  createdAt: string;
  name: string;
  email: string;
  street: string;
  city: string;
  postalCode: string;
  country: string;
  itemsCents: number;
  shippingCents: number;
  totalCents: number;
};

/** The order with this page token, or undefined. */
export function findOrder(db: DatabaseSync, token: string): Order | undefined {
  const row = db
    .prepare(
      `SELECT id, token, created_at AS createdAt, name, email, street, city, postal_code AS postalCode,
              country, items_cents AS itemsCents, shipping_cents AS shippingCents, total_cents AS totalCents
         FROM orders
        WHERE token = ?`,
    )
    .get(token) as OrderRow | undefined;
  if (!row) return undefined;

  const lines = db
    .prepare(
      `SELECT product_id AS productId, name, price_cents AS priceCents, quantity
         FROM order_lines
        WHERE order_id = ?
        ORDER BY rowid`,
    )
    .all(row.id) as OrderLine[];

  const { name, email, street, city, postalCode, ...order } = row;
  // node:sqlite rows have no prototype. Plain objects are easier to pass around and compare.
  return { ...order, customer: { name, email, street, city, postalCode }, lines: lines.map((line) => ({ ...line })) };
}
