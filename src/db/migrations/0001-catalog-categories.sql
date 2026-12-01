-- The fixed list of categories (AD-8). Display names live in each face's text file.
CREATE TABLE categories (
  id INTEGER PRIMARY KEY,
  slug TEXT NOT NULL UNIQUE,
  kind TEXT NOT NULL CHECK (kind IN ('tea', 'teaware')),
  position INTEGER NOT NULL UNIQUE
) STRICT;

INSERT INTO categories (slug, kind, position) VALUES
  ('green', 'tea', 1),
  ('black', 'tea', 2),
  ('oolong', 'tea', 3),
  ('herbal', 'tea', 4),
  ('teaware', 'teaware', 5);
