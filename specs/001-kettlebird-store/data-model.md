# Data Model: Kettlebird Online Store

Money fields are integers in minor units (e.g. cents) of the single shop currency.

## Product
| Field | Type | Rules |
|---|---|---|
| id | int PK | |
| kind | enum: green, black, oolong, herbal, teapot, cup | required |
| name | text ≤ 120 | required |
| short_text | text ≤ 500 | required |
| photo | file path | required; image, ≤ 1200 px after processing |
| price | int ≥ 0 | required, tax-inclusive |
| stock | int ≥ 0 | required |
| visible | bool | default true; false = not listed, viewable or purchasable |
| created_at, updated_at | datetime | |

Derived: `in_stock` = available_units > 0; `available_units` = stock − units in unexpired holds of other pending orders. Public pages expose only in-stock/out-of-stock, never counts.

## Basket (no table)
Held in the visitor's signed session cookie as `{product_id: quantity}`. Re-validated against visibility, stock and current price on every view and at checkout. Quantity ≥ 1.

## Order
| Field | Type | Rules |
|---|---|---|
| id | int PK | public reference is a random token, not the id |
| customer_name, address, email | text | required, validated; country must equal the ship-to country |
| items_total, shipping, total | int | total = items_total + shipping; computed once, charged exactly |
| stripe_session_id | text unique | idempotency key |
| payment_status | enum: pending, paid, failed, refunded | |
| status | enum: new, shipped | meaningful only when paid |
| created_at, paid_at, shipped_at | datetime | |
| customer_email_error, owner_email_error | text null | set when sending fails; visible to owners |

State transitions: `pending → paid` (webhook, stock still covers) · `pending → refunded` (webhook, stock gone; full refund) · `pending → failed` (cancelled/expired) · paid orders: `new → shipped`.
Only `paid` orders appear in the owners' order list; pending/failed/refunded are not "new orders to ship" (scenario 4.3).

## OrderLine
| Field | Type | Rules |
|---|---|---|
| order | FK Order | |
| product | FK Product, nullable-safe (never deleted) | |
| product_name | text | snapshot at purchase |
| unit_price | int | snapshot at purchase |
| quantity | int ≥ 1 | |

Never changed after creation (FR-016).

## StockHold
| Field | Type | Rules |
|---|---|---|
| order | FK Order | one per order line |
| product | FK Product | |
| quantity | int ≥ 1 | |
| expires_at | datetime | created_at + 15 min |
| released | bool | set on cancel/payment outcome |

Active hold = not released, not expired, order pending.

## Owner
Custom user: email (unique, login), password hash, is_active. Exactly two expected; created by `create_owner` command. No sign-up route.

## ShopSettings (single row)
| Field | Type | Rules |
|---|---|---|
| shipping_charge | int ≥ 0 | flat per order; editable in back office |

Country, currency, hold length and legal-page text are configuration/content, not owner-edited rows, except legal page text which is editable markdown stored here (`terms_text`, `privacy_text`).
