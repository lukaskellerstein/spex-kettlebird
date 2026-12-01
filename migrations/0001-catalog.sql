-- 0001: the catalog. Groups, photos, and the things we sell.

-- The groups on the store page, in the order of `position`.
CREATE TABLE categories (
  id       INTEGER PRIMARY KEY,
  slug     TEXT    NOT NULL UNIQUE,
  name     TEXT    NOT NULL,
  position INTEGER NOT NULL UNIQUE
) STRICT;

INSERT INTO categories (slug, name, position) VALUES
  ('green',   'Green tea',        1),
  ('black',   'Black tea',        2),
  ('oolong',  'Oolong tea',       3),
  ('herbal',  'Herbal tea',       4),
  ('teaware', 'Teapots and cups', 5);

-- Photos live in the database, so the whole store is one file to back up.
CREATE TABLE photos (
  id           INTEGER PRIMARY KEY,
  content_type TEXT    NOT NULL,
  data         BLOB    NOT NULL
) STRICT;

-- A tea, a teapot or a cup.
-- price_cents: the price in the smallest unit of the store currency.
--   The store sells in CZK, so this is haléře: 18900 is 189 Kč.
-- stock: how many we have. The store shows only "In stock" or "Out of stock".
CREATE TABLE products (
  id          INTEGER PRIMARY KEY,
  category_id INTEGER NOT NULL REFERENCES categories (id),
  slug        TEXT    NOT NULL UNIQUE,
  name        TEXT    NOT NULL,
  description TEXT    NOT NULL,
  price_cents INTEGER NOT NULL CHECK (price_cents >= 0),
  stock       INTEGER NOT NULL DEFAULT 0 CHECK (stock >= 0),
  photo_id    INTEGER REFERENCES photos (id)
) STRICT;

CREATE INDEX products_by_category ON products (category_id);
