// Ordered, append-only migrations. Names and relations follow the arch spine ER sketch.
export const migrations: { id: string; sql: string }[] = [
  {
    id: "001_core",
    sql: `
    CREATE TABLE kind (
      id text PRIMARY KEY,
      name text NOT NULL,
      sort integer NOT NULL
    );
    INSERT INTO kind (id, name, sort) VALUES
      ('green', 'Green tea', 1),
      ('black', 'Black tea', 2),
      ('oolong', 'Oolong', 3),
      ('herbal', 'Herbal', 4),
      ('teaware', 'Teapots and cups', 5);

    CREATE TABLE product (
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      kind_id text NOT NULL REFERENCES kind(id),
      name text NOT NULL,
      description text NOT NULL DEFAULT '',
      photo_url text,
      hidden boolean NOT NULL DEFAULT false,
      created_at timestamptz NOT NULL DEFAULT now()
    );

    CREATE TABLE variant (
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      product_id uuid NOT NULL REFERENCES product(id) ON DELETE CASCADE,
      label text NOT NULL DEFAULT '',
      price_cents integer NOT NULL CHECK (price_cents >= 0),
      stock integer NOT NULL CHECK (stock >= 0),
      hidden boolean NOT NULL DEFAULT false,
      sort integer NOT NULL DEFAULT 0
    );
    CREATE INDEX variant_product_idx ON variant(product_id);

    CREATE TABLE reservation (
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      variant_id uuid NOT NULL REFERENCES variant(id),
      quantity integer NOT NULL CHECK (quantity > 0),
      checkout_ref text NOT NULL DEFAULT '',
      status text NOT NULL DEFAULT 'held' CHECK (status IN ('held','committed','released')),
      expires_at timestamptz NOT NULL,
      created_at timestamptz NOT NULL DEFAULT now()
    );
    CREATE INDEX reservation_variant_idx ON reservation(variant_id, status);

    CREATE TABLE login_token (
      token_hash text PRIMARY KEY,
      email text NOT NULL,
      expires_at timestamptz NOT NULL,
      used_at timestamptz
    );
    `,
  },
  {
    id: "002_orders",
    sql: `
    CREATE TABLE orders (
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      number integer GENERATED ALWAYS AS IDENTITY UNIQUE,
      source text NOT NULL DEFAULT 'web',
      status text NOT NULL DEFAULT 'paid' CHECK (status IN ('paid','shipped')),
      provider_session_id text UNIQUE,
      customer_name text NOT NULL,
      email text NOT NULL,
      address_line text NOT NULL,
      postal_code text NOT NULL,
      city text NOT NULL,
      country text NOT NULL,
      currency text NOT NULL,
      shipping_cents integer NOT NULL DEFAULT 0 CHECK (shipping_cents >= 0),
      total_cents integer NOT NULL CHECK (total_cents >= 0),
      confirmation_sent_at timestamptz,
      created_at timestamptz NOT NULL DEFAULT now(),
      shipped_at timestamptz
    );

    CREATE TABLE order_line (
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      order_id uuid NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
      variant_id uuid REFERENCES variant(id),
      product_name text NOT NULL,
      variant_label text NOT NULL DEFAULT '',
      unit_price_cents integer NOT NULL CHECK (unit_price_cents >= 0),
      quantity integer NOT NULL CHECK (quantity > 0)
    );
    CREATE INDEX order_line_order_idx ON order_line(order_id);
    `,
  },
  {
    id: "003_checkout",
    sql: `
    CREATE TABLE checkout (
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      status text NOT NULL DEFAULT 'open' CHECK (status IN ('open','paid','expired','cancelled','flagged')),
      provider_session_id text UNIQUE,
      customer_name text NOT NULL,
      email text NOT NULL,
      address_line text NOT NULL,
      postal_code text NOT NULL,
      city text NOT NULL,
      country text NOT NULL,
      currency text NOT NULL,
      shipping_cents integer NOT NULL CHECK (shipping_cents >= 0),
      total_cents integer NOT NULL CHECK (total_cents >= 0),
      expires_at timestamptz NOT NULL,
      created_at timestamptz NOT NULL DEFAULT now()
    );
    CREATE TABLE checkout_line (
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      checkout_id uuid NOT NULL REFERENCES checkout(id) ON DELETE CASCADE,
      variant_id uuid NOT NULL REFERENCES variant(id),
      product_name text NOT NULL,
      variant_label text NOT NULL DEFAULT '',
      unit_price_cents integer NOT NULL CHECK (unit_price_cents >= 0),
      quantity integer NOT NULL CHECK (quantity > 0)
    );
    CREATE INDEX checkout_line_idx ON checkout_line(checkout_id);
    `,
  },
  {
    id: "004_confirmation_tracking",
    sql: `
    ALTER TABLE orders ADD COLUMN confirmation_attempts integer NOT NULL DEFAULT 0;
    ALTER TABLE orders ADD COLUMN confirmation_error text;
    `,
  },
  {
    // Sizes: each existing tea's default variant becomes its 100 g size; teapots and cups stay unsized (label '').
    id: "005_sizes",
    sql: `
    UPDATE variant v SET label = '100 g', sort = 1
      FROM product p WHERE p.id = v.product_id AND p.kind_id <> 'teaware' AND v.label = '';
    CREATE UNIQUE INDEX variant_product_label_idx ON variant(product_id, label);
    `,
  },
];
