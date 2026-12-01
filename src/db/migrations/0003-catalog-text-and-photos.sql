-- A product's short text, and its photos (AD-21). Photo bytes live only here,
-- with their type (taken from the bytes' magic numbers) and SHA-256. Replacing
-- a photo adds a row; a product shows its newest one.
ALTER TABLE products ADD COLUMN short_text TEXT NOT NULL DEFAULT '';

CREATE TABLE photos (
  id INTEGER PRIMARY KEY,
  product_id INTEGER NOT NULL REFERENCES products (id),
  content_type TEXT NOT NULL CHECK (content_type IN ('image/jpeg', 'image/png', 'image/webp')),
  sha256 TEXT NOT NULL CHECK (length(sha256) = 64),
  bytes BLOB NOT NULL
) STRICT;

CREATE INDEX photos_product_id ON photos (product_id);
