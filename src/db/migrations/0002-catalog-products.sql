-- Products and their sellable units (AD-8). A product has no price and no stock;
-- each unit holds its price, stock and an optional size label. Products hide and
-- units retire; neither is ever deleted (INV-6).
CREATE TABLE products (
  id INTEGER PRIMARY KEY,
  category_id INTEGER NOT NULL REFERENCES categories (id),
  slug TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL CHECK (length(trim(name, char(9, 10, 13, 32))) > 0),
  hidden INTEGER NOT NULL DEFAULT 0 CHECK (hidden IN (0, 1))
) STRICT;

CREATE INDEX products_category_id ON products (category_id);

CREATE TABLE sellable_units (
  id INTEGER PRIMARY KEY,
  product_id INTEGER NOT NULL REFERENCES products (id),
  size_label TEXT NOT NULL DEFAULT '',
  price_minor INTEGER NOT NULL CHECK (price_minor >= 0),
  stock INTEGER NOT NULL CHECK (stock >= 0)
) STRICT;

CREATE INDEX sellable_units_product_id ON sellable_units (product_id);
