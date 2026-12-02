# Contract: Stripe integration

## Outbound: create Checkout Session (on `POST /checkout/pay/`)
- Mode `payment`, currency = shop currency.
- One line item per order line (name and unit price from our order snapshot) plus one "Shipping" line; Stripe total MUST equal `Order.total`.
- `client_reference_id` = order token; `customer_email` = customer email; `metadata.order` = order token.
- `success_url` = `/checkout/return/?o=<token>`; `cancel_url` = `/checkout/cancelled/?o=<token>`.
- Stored on the order as `stripe_session_id`. No card data is ever received.

## Inbound: `POST /webhooks/stripe/`
- Signature verified with the webhook signing secret; invalid signature → 400, nothing processed.
- Events handled:

| Event | Action |
|---|---|
| `checkout.session.completed` with `payment_status=paid` | Look up order by `stripe_session_id`. If already `paid`/`refunded`: no-op, 200 (idempotent). Else in one transaction: if every line's stock ≥ quantity → decrement stock, mark paid, release holds, then send customer + owner emails. If not → create full refund, mark `refunded`, send refund email. |
| `checkout.session.expired` | Mark `failed`, release holds. |
| other | Ignored, 200. |

- Always respond 200 after durable processing; email or refund-API failures are recorded and retried via Stripe's webhook redelivery or the owners' resend action, never by double-recording the order.
- Replays and duplicate deliveries MUST yield exactly one paid order (FR-010).
