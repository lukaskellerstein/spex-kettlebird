# Contract: HTTP routes

The store is one web server at `http://localhost:4545` (research R11). This
feature has 4 routes. All of them are `GET` (and `HEAD`). There is no JSON API.

Every response has these headers (research R15):

- `Content-Security-Policy: default-src 'self'; img-src 'self'; style-src 'self'; object-src 'none'; base-uri 'none'; frame-ancestors 'none'`
- `X-Content-Type-Options: nosniff`
- `Referrer-Policy: no-referrer`
- The other defaults of Hono `secureHeaders`.

---

## `GET /` — the store page

| Case | Status | `Content-Type` | Body |
|:--|:--|:--|:--|
| Products found | `200` | `text/html; charset=utf-8` | Store page, see `store-page.md` |
| No products at all | `200` | `text/html; charset=utf-8` | Store page with `No products yet` (FR-015) |
| The store cannot read its data | `503` | `text/html; charset=utf-8` | Closed page, see `store-page.md` (FR-016) |

- `Cache-Control: no-cache`. The page always shows the current stock.
- The full error goes to the Terminal window only, never to the body.

## `GET /photos/{productId}` — a product photo

`{productId}` is the product `id` (a whole number).

| Case | Status | `Content-Type` | Body |
|:--|:--|:--|:--|
| The product has a photo | `200` | the stored type: `image/jpeg`, `image/png`, or `image/webp` | the photo bytes |
| Unknown id, no photo, an id that is not a number, or a read error | `200` | `image/svg+xml` | the placeholder image (FR-013, research R13) |

- Photo: `Cache-Control: public, max-age=300`.
- Placeholder from this route: `Cache-Control: no-store`, so a real photo shows
  as soon as it can load.
- A read error goes to the Terminal window.

## `GET /static/{file}` — the store's own files

| File | `Content-Type` | Use |
|:--|:--|:--|
| `/static/styles.css` | `text/css; charset=utf-8` | All page styles. No inline styles. |
| `/static/placeholder.svg` | `image/svg+xml` | The placeholder image. |

- Served from the `public/` folder only. A path outside it gets `404`.
- `Cache-Control: public, max-age=300`.

## Any other path

| Case | Status | `Content-Type` | Body |
|:--|:--|:--|:--|
| Unknown path | `404` | `text/html; charset=utf-8` | Not-found page, see `store-page.md` |
| A method other than `GET` or `HEAD` | `404` or `405` | — | No body needed. This feature takes no input (FR-017). |

## Not in this feature

No basket, checkout, login, or form routes (FR-017). No cookies are set.
