# Data model: Store catalog

**Feature**: `specs/001-store-catalog/spec.md` | **Research**: `research.md`

All store data lives in one SQLite file, `data/kettlebird.db` (research R5).
This feature has two tables, `product` and `product_photo`. The groups are a
fixed list in the code, not a table.

---

## Group (fixed list in code)

The spec fixes the list (FR-002). The code holds it as one `as const` list in
`src/catalog/groups.ts`. The database stores only the code, and a `CHECK`
rule allows only these 5 codes.

| Code | Heading on the page | Place | A price buys | Unit text after the price |
|:--|:--|:--|:--|:--|
| `green` | Green tea | 1 | one 100 g pack | `for 100 g` |
| `black` | Black tea | 2 | one 100 g pack | `for 100 g` |
| `oolong` | Oolong tea | 3 | one 100 g pack | `for 100 g` |
| `herbal` | Herbal tea | 4 | one 100 g pack | `for 100 g` |
| `teaware` | Teapots and cups | 5 | one item | `each` |

**Why code, not a table**: the list changes only with a new spec. A table would
need its own seed step and a join, for 5 fixed rows. Sizes (009) will need the
"tea or not" fact, and the code list has it as the unit.

---

## Product

One thing that Kettlebird sells: a tea, a teapot, or a cup.

| Field | SQLite column | Type | Rules |
|:--|:--|:--|:--|
| Id | `id` | `INTEGER PRIMARY KEY` | Given by SQLite. Used in the photo URL. |
| Group | `group_code` | `TEXT NOT NULL` | One of the 5 codes above (FR-003). |
| Name | `name` | `TEXT NOT NULL` | Not empty after trim. Any Unicode text. |
| Short text | `short_text` | `TEXT NOT NULL` | Not empty after trim. No length limit yet (limits come in 007). |
| Price | `price_czk` | `INTEGER NOT NULL` | Whole korunas, more than 0. For a tea: one 100 g pack. Else: one item (FR-006, FR-007). |
| Stock | `stock` | `INTEGER NOT NULL` | Packs or items on hand, 0 or more. Never shown as a number (FR-011). |

**Table rules** (`STRICT` table):

- `CHECK (group_code IN ('green','black','oolong','herbal','teaware'))`
- `CHECK (length(trim(name)) > 0)`
- `CHECK (length(trim(short_text)) > 0)`
- `CHECK (price_czk > 0)`
- `CHECK (stock >= 0)`

**Derived values** (in code, not stored):

- Stock mark: `In stock` when `stock >= 1`, `Out of stock` when `stock = 0`
  (FR-008).
- Price text: see research R8 and `contracts/store-page.md`.
- Photo URL: `/photos/{id}` when a `product_photo` row exists, else
  `/static/placeholder.svg`.

**Order on the page**: by group place, then by name with
`Intl.Collator('en', { sensitivity: 'base', numeric: true })`, then by `id`
(FR-004, research R9).

---

## Product photo

The photo of one product. A product has 0 or 1 photo.

| Field | SQLite column | Type | Rules |
|:--|:--|:--|:--|
| Product | `product_id` | `INTEGER PRIMARY KEY` | `REFERENCES product(id) ON DELETE CASCADE` |
| Type | `mime_type` | `TEXT NOT NULL` | `image/jpeg`, `image/png`, or `image/webp` |
| Bytes | `bytes` | `BLOB NOT NULL` | 1 byte to 2 MB |

**Table rules** (`STRICT` table):

- `CHECK (mime_type IN ('image/jpeg','image/png','image/webp'))`
- `CHECK (length(bytes) BETWEEN 1 AND 2097152)`

**Why a separate table**: the page query lists all products and never needs
the photo bytes (research R5).

---

## Database settings and version

Set on every open:

- `PRAGMA foreign_keys = ON`
- `PRAGMA journal_mode = DELETE`
- `PRAGMA synchronous = FULL`

Schema version: `PRAGMA user_version`.

| `user_version` | Meaning |
|:--|:--|
| 0 | New, empty file. The next start creates the schema and loads the samples. |
| 1 | Schema of this feature. Samples were loaded once. |
| more than 1 | Made by a newer version of the store. The store does not start (message `newer-data`, see `contracts/operator.md`). |

---

## Sample products (files, not tables)

The products that ship with the store (research R7).

- `samples/products.json`: the list. Format:
  `contracts/sample-products.schema.json`.
- `samples/photos/`: the photo files that the list names.
- `samples/photos/CREDITS.md`: where each image comes from.

### Rules for the shipped sample set (FR-021)

A unit test checks these on `samples/products.json`:

- At least 2 products in each of `green`, `black`, `oolong`, `herbal`.
- At least 2 products in `teaware`. At least 1 of them is a teapot and 1 is a
  cup. The data does not say which is which, so this part is a review check,
  not a test.
- Every product has a photo and a short text.
- At least 1 product has `stock: 0`.
- Special characters in at least one name or text (for example `Pu'er`, `—`,
  `抹茶`), so the page test sees them.

### Checks before the first start writes anything (FR-023)

The store checks every sample product and lists every error. If there is one
error or more, it writes nothing and does not start.

From the spec (FR-023):

| Error | Message part |
|:--|:--|
| No name, or an empty name | `has no name.` |
| No price | `has no price.` |
| Price of 0 or less | `the price must be more than 0 Kč.` |
| Stock below 0 | `the stock cannot be below 0.` |
| No group, or an unknown group | `the group "x" is unknown. Use green, black, oolong, herbal, or teaware.` |

Extra checks that this plan adds, because the data could not be stored
otherwise:

| Error | Message part |
|:--|:--|
| No stock | `has no stock.` |
| Price or stock not a whole number | `the price must be a whole number of korunas.` / `the stock must be a whole number.` |
| No short text, or an empty one | `has no short text.` |
| Photo file named, but not found | `the photo "x" is not in samples/photos.` |
| Photo is not JPEG, PNG, or WebP | `the photo "x" is not a JPEG, PNG, or WebP image.` |
| Photo bigger than 2 MB | `the photo "x" is bigger than 2 MB.` |

Each line starts with `Sample product {n}` and, if the product has a name,
`("{name}")`. `{n}` counts from 1, in file order. Example:

```text
Sample product 4 ("Sencha"): the price must be more than 0 Kč.
```

A missing `photo` field is not an error. That product shows the placeholder
(spec edge case). The shipped set still has a photo for every product.

---

## State: the store data over time

```text
 no file, or user_version = 0
            │
            │  start: check samples ──(errors)──► stop, write nothing, exit 1
            │         one transaction:
            │           create tables, insert samples, user_version = 1
            ▼
   user_version = 1  ◄──── every later start: no change, samples not loaded
            │
            │  owner copies the data folder (store stopped)
            ▼
   backup copy ──── put back as data/, start ────► user_version = 1, same products
```

This feature never writes after the first start. The back office (006, 007)
adds the first writes.

---

## Changes later specs will make (not in this feature)

- 007 adds a "hidden" state for a product, and edits to all fields.
- 009 moves price and stock into a table with one row for each size, for teas
  only.
