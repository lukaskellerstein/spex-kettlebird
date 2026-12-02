# Contract: HTTP routes

All over HTTPS. Server-rendered HTML; forms are CSRF-protected except the Stripe webhook.

## Public (no sign-in)
| Method & path | Purpose | Notes |
|---|---|---|
| GET `/` | Catalogue grouped by kind | visible products only (FR-001..002) |
| GET `/products/<id>/` | Product detail | 404 if hidden (FR-003) |
| POST `/basket/add/` | Add product + quantity | refuses hidden or out-of-stock (FR-004) |
| GET `/basket/` | View basket | shows current prices, flags unavailable items |
| POST `/basket/update/`, `/basket/remove/` | Change quantity / remove | |
| GET/POST `/checkout/` | Name, address, email, country; shows items, shipping, total | validation errors inline; non-home country refused (FR-006..008); empty basket redirects |
| POST `/checkout/pay/` | Create pending order + holds, redirect to Stripe | 409-style page if stock changed |
| GET `/checkout/return/?o=<token>` | After payment: paid confirmation, "refunded, out of stock" notice, or "still processing" | shows state from our DB, never trusts the query string |
| GET `/checkout/cancelled/?o=<token>` | Cancelled payment | releases holds, keeps basket (FR-013) |
| GET `/legal/terms/`, `/legal/privacy/` | Owner-supplied notices | |
| POST `/webhooks/stripe/` | Stripe events | see [stripe-webhook.md](stripe-webhook.md) |

## Back office (owner sign-in required; deny by default)
| Method & path | Purpose |
|---|---|
| GET/POST `/office/login/`, POST `/office/logout/` | Email + password; throttled |
| GET/POST `/office/password-reset/…` | Request and confirm reset by emailed link (these four reset routes are the only unauthenticated `/office/` paths) |
| GET `/office/` | New orders (paid, status new) |
| GET `/office/orders/` , `/office/orders/<token>/` | All paid orders; order detail (linked from owner notice) |
| POST `/office/orders/<token>/ship/` | Mark shipped (FR-017) |
| POST `/office/orders/<token>/resend-email/` | Retry confirmation email |
| GET `/office/products/`, GET/POST `/office/products/new/`, GET/POST `/office/products/<id>/` | List, add, edit |
| POST `/office/products/<id>/hide/`, `/show/` | Hide / show (FR-016) |
| GET/POST `/office/settings/` | Shipping charge, legal texts (FR-018) |
| GET/POST `/office/account/` | Change own email and password (FR-019) |

Validation: negative price/stock or empty required fields are refused with messages (edge cases). Unauthenticated access to any other `/office/` path redirects to login and reveals nothing; POSTs without sign-in are refused (SC-006).

## Emails (outbound)
| Email | To | Trigger |
|---|---|---|
| Order confirmation | customer | order becomes paid (items, quantities, totals, address) |
| New paid order | both owners | order becomes paid; link to `/office/orders/<token>/` |
| Password reset | owner | reset requested |
| Out-of-stock refund | customer | late payment refunded |
