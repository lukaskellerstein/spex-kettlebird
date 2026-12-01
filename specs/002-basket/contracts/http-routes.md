# Contract: HTTP routes (changes from 001)

This file lists only what 002 adds or changes. Every 001 route stays as it is
in `specs/001-store-catalog/contracts/http-routes.md`, except where this file
says so.

---

## Headers on every response (changed)

The Content Security Policy of 001 gets 3 more parts (research B11):

```text
default-src 'self'; script-src 'self'; connect-src 'self'; img-src 'self';
style-src 'self'; object-src 'none'; base-uri 'none'; form-action 'none';
frame-ancestors 'none'
```

The other headers of 001 do not change. The store still sets **no cookie**.

## `GET /` — the store page (changed)

Same status codes and headers as 001. The HTML gets "Add to basket" buttons
and the basket link. See [basket-ui.md](basket-ui.md).

## `GET /basket` — the basket page (new)

| Case | Status | `Content-Type` | Body |
|:--|:--|:--|:--|
| Always | `200` | `text/html; charset=utf-8` | Basket page frame, see [basket-ui.md](basket-ui.md) |

- The server does not read products for this route. The script loads the
  lines with `POST /basket/view`. So this page shows even when the data
  cannot be read, and the script shows the closed text (spec edge case).
- `Cache-Control: no-cache`.

## `POST /basket/add` — put one product in the basket (new)

Reads the product table. Writes nothing.

**Request**

- `Content-Type: application/json`
- Body, at most 16 KB:

```json
{
  "lines": [{ "id": 12, "amount": 2, "name": "Sencha" }],
  "productId": 1
}
```

| Field | Rule |
|:--|:--|
| `lines` | Array, at most 200 items. Line rules in [browser-storage.md](browser-storage.md). A line that breaks a rule is dropped with no note. Lines with one `id` join. |
| `productId` | Whole number ≥ 1. |

**Response `200`**, `application/json`, `Cache-Control: no-store`:

```json
{
  "result": "added",
  "lines": [
    { "id": 12, "amount": 2, "name": "Sencha" },
    { "id": 1, "amount": 1, "name": "Cast-iron teapot" }
  ],
  "count": 3,
  "note": "Cast-iron teapot is in your basket"
}
```

| `result` | When | `lines` | `note` |
|:--|:--|:--|:--|
| `added` | Stock ≥ amount after the add | +1, or a new line at the end | `{name} is in your basket` |
| `at-limit` | The basket already holds all the stock | not changed | `We do not have more of this in stock` |
| `out-of-stock` | Stock is 0 | not changed | `Out of stock` |
| `unknown` | No product with this id | not changed | `This product is no longer in the store` |

- `lines` always holds the names of now, from the product table.
- The body never holds a stock count (001 FR-011).

**Errors**

| Case | Status | Body |
|:--|:--|:--|
| `Content-Type` is not `application/json` | `415` | `{ "error": "bad-request" }` |
| Body over 16 KB | `413` | `{ "error": "bad-request" }` |
| Not JSON, no `lines` array, more than 200 lines, bad `productId` | `400` | `{ "error": "bad-request" }` |
| The store cannot read its data | `503` | `{ "error": "closed" }` |

The full error goes to the Terminal window only, as in 001.

## `POST /basket/view` — check the basket and render it (new)

Reads the product table. Writes nothing.

**Request**: the same as `/basket/add`, without `productId`.

```json
{ "lines": [{ "id": 12, "amount": 2, "name": "Sencha" }] }
```

**Response `200`**, `application/json`, `Cache-Control: no-store`:

```json
{
  "lines": [{ "id": 12, "amount": 2, "name": "Sencha" }],
  "count": 2,
  "html": "<div class=\"basket\">…</div>"
}
```

| Field | Meaning |
|:--|:--|
| `lines` | The checked basket: gone products out, amounts clamped to the stock, names of now. The script stores it. |
| `count` | Sum of all amounts in `lines`. |
| `html` | The basket area, made with `html` from `hono/html`. Every product value is escaped. Structure in [basket-ui.md](basket-ui.md). |

**Errors**: the same as `/basket/add`.

## Other methods

`GET /basket/add` and `GET /basket/view`: `404`, as any unknown path in 001.
`POST` to any other path: `404`.

## Not in this feature

No checkout, payment, or login route (FR-016). No cookie. No route writes to
the data file.
