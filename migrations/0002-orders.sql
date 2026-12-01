-- 0002: orders. At the checkout a visitor gives a name, an address and an
-- email, with no account. The store saves the order, with its lines, the
-- shipping charge and the total. There is no payment yet (spec 004).

-- One order. Amounts are in haléře, like products.price_cents.
-- token: a long random text. The visitor's order page is /orders/<token>, so
--   nobody finds the name and address of another order from its number.
-- form_key: a random text in the checkout form. A second click on the button
--   sends the same key, and gets the same order, not a second one.
-- country: always the store country (SHOP.country). We ship only inside it.
CREATE TABLE orders (
  id             INTEGER PRIMARY KEY,
  token          TEXT    NOT NULL UNIQUE,
  form_key       TEXT    NOT NULL UNIQUE,
  placed_at      TEXT    NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ', 'now')),
  name           TEXT    NOT NULL,
  email          TEXT    NOT NULL,
  street         TEXT    NOT NULL,
  city           TEXT    NOT NULL,
  postal_code    TEXT    NOT NULL,
  country        TEXT    NOT NULL,
  items_cents    INTEGER NOT NULL CHECK (items_cents >= 0),
  shipping_cents INTEGER NOT NULL CHECK (shipping_cents >= 0),
  total_cents    INTEGER NOT NULL CHECK (total_cents = items_cents + shipping_cents)
) STRICT;

-- One product in an order, in the order of the basket. The name and the price
-- are copies from the time of the order, so a later change to the product
-- does not change the order. product_id becomes NULL if the product is deleted.
CREATE TABLE order_lines (
  order_id    INTEGER NOT NULL REFERENCES orders (id) ON DELETE CASCADE,
  position    INTEGER NOT NULL CHECK (position > 0),
  product_id  INTEGER REFERENCES products (id) ON DELETE SET NULL,
  name        TEXT    NOT NULL,
  price_cents INTEGER NOT NULL CHECK (price_cents >= 0),
  quantity    INTEGER NOT NULL CHECK (quantity > 0),
  PRIMARY KEY (order_id, position)
) STRICT;
