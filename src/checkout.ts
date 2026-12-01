import { randomBytes } from 'node:crypto';
import { priceBasket, type Basket, type PricedBasket } from './basket.ts';
import { SHOP } from './config.ts';
import { transaction, type Database } from './db.ts';

/**
 * The checkout: the visitor gives a name, an email and an address in the
 * store country, with no account. The store saves the order with its lines,
 * the shipping charge and the total, and takes the products from the stock.
 */

/** What the visitor writes in the checkout form. */
export type Details = {
  name: string;
  email: string;
  /** The street and the house number, for example "Lipová 12". */
  street: string;
  city: string;
  /** A Czech postal code, always written as "110 00". */
  postalCode: string;
};

export type Field = keyof Details;
export type FieldErrors = Partial<Record<Field, string>>;

export const FIELDS: readonly Field[] = ['name', 'email', 'street', 'city', 'postalCode'];

export const EMPTY_DETAILS: Details = { name: '', email: '', street: '', city: '', postalCode: '' };

/** The longest text that each field takes. */
export const MAX_LENGTH: Record<Field, number> = {
  name: 100,
  // The longest address that email allows (RFC 5321).
  email: 254,
  street: 100,
  city: 100,
  postalCode: 6,
};

/** The amounts at the checkout. Every amount is in haléře. */
export type Totals = { itemsCents: number; shippingCents: number; totalCents: number };

// The browser's own email check (WHATWG), plus a dot in the domain: an
// address like "jana@localhost" cannot get mail from the store.
const EMAIL =
  /^[A-Za-z0-9.!#$%&'*+/=?^_`{|}~-]+@[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?(?:\.[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?)+$/;

// A Czech postal code (PSČ) has 5 digits, and starts with 1 to 7. Slovak
// codes start with 0, 8 or 9, so they are outside the country.
const FIVE_DIGITS = /^(\d{3}) ?(\d{2})$/;
const CZECH_FIRST_DIGIT = /^[1-7]/;

/** A random text for the order page link and the form key: 22 characters, 128 bits. */
const TOKEN = /^[A-Za-z0-9_-]{22}$/;

export function newToken(): string {
  return randomBytes(16).toString('base64url');
}

export function isToken(value: string): boolean {
  return TOKEN.test(value);
}

/**
 * Reads and checks the checkout form. It gives back the values, cleaned up,
 * so the form can show them again, and a message for each field that is wrong.
 * Only the form of the email is checked: the confirmation email shows if it arrives.
 */
export function readDetails(form: URLSearchParams): { details: Details; errors: FieldErrors } {
  const details = { ...EMPTY_DETAILS };
  for (const field of FIELDS) details[field] = clean(form.get(field) ?? '');

  const errors: FieldErrors = {};
  const tooLong = (field: Field) => details[field].length > MAX_LENGTH[field];

  if (details.name === '') errors.name = 'Write your name.';
  else if (tooLong('name')) errors.name = `Write your name in ${MAX_LENGTH.name} characters or fewer.`;

  if (details.email === '') errors.email = 'Write your email address.';
  else if (tooLong('email') || !EMAIL.test(details.email)) {
    errors.email = 'This is not an email address. Write it like jana.novakova@example.cz.';
  }

  if (details.street === '') errors.street = 'Write your street and house number.';
  else if (tooLong('street')) errors.street = `Write the street in ${MAX_LENGTH.street} characters or fewer.`;
  else if (!/\d/.test(details.street)) errors.street = 'Add the house number, for example Lipová 12.';

  if (details.city === '') errors.city = 'Write your town or city.';
  else if (tooLong('city')) errors.city = `Write the town in ${MAX_LENGTH.city} characters or fewer.`;

  const postal = FIVE_DIGITS.exec(details.postalCode);
  if (details.postalCode === '') {
    errors.postalCode = 'Write your postal code.';
  } else if (!postal) {
    errors.postalCode = 'A postal code has 5 digits, for example 110 00.';
  } else if (!CZECH_FIRST_DIGIT.test(details.postalCode)) {
    errors.postalCode = `We ship only inside ${SHOP.countryName}. A Czech postal code starts with 1 to 7.`;
  } else {
    details.postalCode = `${postal[1]} ${postal[2]}`;
  }

  return { details, errors };
}

/** One line of text: no control characters, single spaces, no spaces at the ends. */
function clean(value: string): string {
  return value.normalize('NFC').replace(/[\p{Cc}\s]+/gu, ' ').trim();
}

/**
 * True if the store can take an order for this basket: it has at least one
 * line, and it has every line in the amount that the visitor asked for.
 * A line that is out of stock now, or above the stock of now, stops the checkout.
 */
export function canCheckout(basket: PricedBasket): boolean {
  return basket.lines.length > 0 && basket.lines.every((line) => line.quantity === line.wanted);
}

/** The teas, the shipping charge, and the sum of the two. */
export function totalsOf(basket: PricedBasket): Totals {
  const shippingCents = SHOP.shippingCents;
  return { itemsCents: basket.totalCents, shippingCents, totalCents: basket.totalCents + shippingCents };
}

export type PlaceResult =
  | { ok: true; token: string }
  /**
   * empty: nothing to order. stock: a line is out of stock now, or above the
   * stock of now. total: the total is not the one the visitor saw.
   */
  | { ok: false; reason: 'empty' | 'stock' | 'total'; basket: PricedBasket };

/**
 * Saves the order and takes its products from the stock, in one transaction,
 * so two visitors never get the last teapot both. Nothing is saved if the
 * basket is empty, if a line is short of stock, or if the total is not the
 * one that the visitor saw on the checkout page. A form key that already has
 * an order gives back that order.
 */
export function placeOrder(
  db: Database,
  basket: Basket,
  details: Details,
  { formKey, seenTotalCents }: { formKey: string; seenTotalCents: number },
): PlaceResult {
  return transaction<PlaceResult>(db, () => {
    const placed = orderTokenForKey(db, formKey);
    if (placed) return { ok: true, token: placed };

    const priced = priceBasket(db, basket);
    if (priced.lines.length === 0) return { ok: false, reason: 'empty', basket: priced };
    if (!canCheckout(priced)) return { ok: false, reason: 'stock', basket: priced };
    const totals = totalsOf(priced);
    if (totals.totalCents !== seenTotalCents) return { ok: false, reason: 'total', basket: priced };

    const token = newToken();
    const { lastInsertRowid: orderId } = db
      .prepare(
        `INSERT INTO orders (token, form_key, name, email, street, city, postal_code, country,
                             items_cents, shipping_cents, total_cents)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        token,
        formKey,
        details.name,
        details.email,
        details.street,
        details.city,
        details.postalCode,
        SHOP.country,
        totals.itemsCents,
        totals.shippingCents,
        totals.totalCents,
      );

    const insertLine = db.prepare(
      `INSERT INTO order_lines (order_id, position, product_id, name, price_cents, quantity)
       VALUES (?, ?, ?, ?, ?, ?)`,
    );
    const takeStock = db.prepare('UPDATE products SET stock = stock - ? WHERE id = ? AND stock >= ?');
    priced.lines.forEach((line, index) => {
      insertLine.run(orderId, index + 1, line.productId, line.name, line.priceCents, line.quantity);
      if (takeStock.run(line.quantity, line.productId, line.quantity).changes !== 1) {
        throw new Error(`Not enough stock of product ${line.productId}, after the check.`);
      }
    });
    return { ok: true, token };
  });
}

/** The order page link of the order that this form key placed, if there is one. */
export function orderTokenForKey(db: Database, formKey: string): string | undefined {
  const row = db.prepare('SELECT token FROM orders WHERE form_key = ?').get(formKey) as
    | { token: string }
    | undefined;
  return row?.token;
}

/** A saved order, as its page shows it. */
export type Order = Totals &
  Details & {
    id: number;
    placedAt: string;
    country: string;
    lines: { name: string; priceCents: number; quantity: number; totalCents: number }[];
  };

export function findOrder(db: Database, token: string): Order | undefined {
  const row = db
    .prepare(
      `SELECT id, placed_at, name, email, street, city, postal_code, country,
              items_cents, shipping_cents, total_cents
         FROM orders
        WHERE token = ?`,
    )
    .get(token) as
    | {
        id: number;
        placed_at: string;
        name: string;
        email: string;
        street: string;
        city: string;
        postal_code: string;
        country: string;
        items_cents: number;
        shipping_cents: number;
        total_cents: number;
      }
    | undefined;
  if (!row) return undefined;

  const lines = db
    .prepare('SELECT name, price_cents, quantity FROM order_lines WHERE order_id = ? ORDER BY position')
    .all(row.id) as { name: string; price_cents: number; quantity: number }[];

  return {
    id: row.id,
    placedAt: row.placed_at,
    name: row.name,
    email: row.email,
    street: row.street,
    city: row.city,
    postalCode: row.postal_code,
    country: row.country,
    itemsCents: row.items_cents,
    shippingCents: row.shipping_cents,
    totalCents: row.total_cents,
    lines: lines.map((line) => ({
      name: line.name,
      priceCents: line.price_cents,
      quantity: line.quantity,
      totalCents: line.price_cents * line.quantity,
    })),
  };
}
