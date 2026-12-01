import type { AppRouter } from "../app.ts";
import { itemName } from "../catalog.ts";
import { emailsForOrder, enqueueEmail, flushOutbox, retryEmail } from "../email/outbox.ts";
import { orderShipped, trackingChanged } from "../email/templates.ts";
import { html, type SafeHtml } from "../lib/html.ts";
import { formString, HttpError, htmlResponse, redirect } from "../lib/http.ts";
import {
  changeTracking,
  cleanTracking,
  countOrders,
  getOrder,
  listOrders,
  markShipped,
  TRACKING_MAX_LENGTH,
  trackingError,
  type Order,
  type OrderStatus,
} from "../orders.ts";
import { errorInfo } from "../log.ts";
import { cancelAndRefund, providerLabel, RefundError } from "../payments/refund.ts";
import { adminPage, csrfField, money, trackingHtml } from "../views/layout.ts";
import { guarded, type AdminCtx } from "./guard.ts";
import { legalWarning } from "./legalPages.ts";

const TABS: { status: OrderStatus; label: string; help: string }[] = [
  { status: "paid", label: "New", help: "Paid and waiting to ship. Oldest first." },
  { status: "shipped", label: "Shipped", help: "Newest first." },
  { status: "pending", label: "Waiting for payment", help: "The customer has not paid yet. These cancel themselves if nobody pays." },
  {
    status: "cancelled",
    label: "Cancelled",
    help: "Never paid, or cancelled by you with the money given back. The stock went back.",
  },
];

const NOTICES: Record<string, string> = {
  shipped: "Marked as shipped.",
  "shipped-emailed": "Marked as shipped. The customer gets an email that the order is on its way.",
  cancelled: "Order cancelled. The money goes back to the customer, and the items are back in stock.",
  tracking: "Tracking saved. The customer's order page shows it now.",
  "tracking-emailed": "Tracking saved. The customer gets an email with it.",
  "tracking-removed": "Tracking removed. The customer's order page shows none now.",
  "tracking-same": "The tracking did not change, so no email went out.",
};

const STATUS_LABEL: Record<OrderStatus, string> = {
  pending: "Waiting for payment",
  paid: "New",
  shipped: "Shipped",
  cancelled: "Cancelled",
};

export function formatDate(iso: string | null, locale: string): string {
  if (!iso) return "";
  return new Intl.DateTimeFormat(locale, { dateStyle: "medium", timeStyle: "short" }).format(new Date(iso));
}

function badge(status: OrderStatus): SafeHtml {
  return html`<span class="badge ${status}">${STATUS_LABEL[status]}</span>`;
}

function refundBadge(o: Order): SafeHtml | "" {
  if (o.refundFailedAt) return html` <span class="badge cancelled">refund failed</span>`;
  return o.refundedAt ? html` <span class="badge">refunded</span>` : "";
}

function ordersPage(ctx: AdminCtx): Response {
  const param = ctx.url.searchParams.get("status");
  const tab = TABS.find((t) => t.status === param) ?? TABS[0]!;
  const counts = countOrders(ctx.deps.db);
  const orders = listOrders(ctx.deps.db, tab.status);
  const locale = ctx.deps.config.locale;
  const body = html`${legalWarning(ctx)}<h1>Orders</h1>
<nav class="tabs">${TABS.map(
    (t) => html`<a href="/admin?status=${t.status}" class="${t.status === tab.status ? "active" : ""}">${t.label} (${counts[t.status]})</a>`,
  )}</nav>
<p class="hint">${tab.help}</p>
${
  orders.length === 0
    ? html`<p>No orders here.</p>`
    : html`<table>
  <thead><tr><th>Order</th><th>Date</th><th>Customer</th><th>Items</th><th class="num">Total</th></tr></thead>
  <tbody>${orders.map(
    (o) => html`<tr>
    <td><a href="/admin/orders/${o.id}">${o.number}</a>${refundBadge(o)}${
      o.adminNote ? html` <span class="badge cancelled" title="${o.adminNote}">note</span>` : ""
    }</td>
    <td>${formatDate(o.paidAt ?? o.createdAt, locale)}</td>
    <td>${o.name}<br><span class="hint">${o.city}</span></td>
    <td>${o.lines.reduce((n, l) => n + l.quantity, 0)}</td>
    <td class="num">${money(ctx, o.totalCents)}</td>
  </tr>`,
  )}</tbody>
</table>`
}`;
  return htmlResponse(adminPage(ctx, { title: "Orders", body }));
}

function cancelForm(ctx: AdminCtx, o: Order): SafeHtml {
  const provider = providerLabel(o.paymentProvider, true);
  return html`<form method="post" action="/admin/orders/${o.id}/cancel" class="panel">
      ${csrfField(ctx)}
      <h2>Cancel this order</h2>
      <p class="hint">${provider} gives the whole payment (${money(ctx, o.totalCents)}) back to the customer, and the items go back into stock. This cannot be undone.</p>
      <p><label><input type="checkbox" name="email" value="1" checked> Email the customer about it</label></p>
      <button class="danger" data-confirm="Cancel order ${o.number} and give ${money(ctx, o.totalCents)} back to ${o.name}? This cannot be undone.">Cancel and refund</button>
    </form>`;
}

/** What the owner typed into the ship or tracking form. Kept when the form comes back with an error. */
type TrackingInput = { tracking: string; emailCustomer: boolean };

function shipForm(ctx: AdminCtx, o: Order, input: TrackingInput): SafeHtml {
  return html`<form method="post" action="/admin/orders/${o.id}/ship" class="panel">
      ${csrfField(ctx)}
      <h2>Ship this order</h2>
      <label for="tracking">Tracking number or link <span class="hint">(optional)</span></label>
      <p class="hint">From the carrier. The customer sees it on their order page and in the email.</p>
      <input type="text" id="tracking" name="tracking" value="${input.tracking}" maxlength="${TRACKING_MAX_LENGTH}" autocomplete="off">
      <label class="choice"><input type="checkbox" name="email" value="1"${input.emailCustomer ? " checked" : ""}> Email the customer that it is on its way</label>
      <button data-confirm="Mark order ${o.number} as shipped?">Mark as shipped</button>
    </form>`;
}

/** On a shipped order: add the tracking later, fix a typo in it, or remove it. */
function trackingForm(ctx: AdminCtx, o: Order, input: TrackingInput): SafeHtml {
  return html`<form method="post" action="/admin/orders/${o.id}/tracking" class="panel">
      ${csrfField(ctx)}
      <h2>${o.tracking ? "Change the tracking" : "Add tracking"}</h2>
      <label for="tracking">Tracking number or link</label>
      <p class="hint">The customer's order page shows the new text at once. Leave it empty to remove the tracking.</p>
      <input type="text" id="tracking" name="tracking" value="${input.tracking}" maxlength="${TRACKING_MAX_LENGTH}" autocomplete="off">
      <label class="choice"><input type="checkbox" name="email" value="1"${input.emailCustomer ? " checked" : ""}> Email the customer the new tracking</label>
      <button>Save tracking</button>
    </form>`;
}

function orderDetail(
  ctx: AdminCtx,
  o: Order,
  opts: { notice?: string | null; error?: string | null; status?: number; input?: TrackingInput } = {},
): Response {
  const locale = ctx.deps.config.locale;
  const emails = emailsForOrder(ctx.deps.db, o.id);
  const body = html`<p><a href="/admin?status=${o.status}">← ${STATUS_LABEL[o.status]} orders</a></p>
<h1>Order ${o.number} ${badge(o.status)}</h1>
${o.adminNote ? html`<p class="error">${o.adminNote}</p>` : ""}
<div class="two-col">
  <div class="stack">
    <table>
      <thead><tr><th>Item</th><th class="num">Price</th><th class="num">Qty</th><th class="num">Total</th></tr></thead>
      <tbody>${o.lines.map(
        (l) => html`<tr><td>${itemName(l.productName, l.sizeGrams)}</td><td class="num">${money(ctx, l.unitPriceCents)}</td><td class="num">${l.quantity}</td><td class="num">${money(ctx, l.lineTotalCents)}</td></tr>`,
      )}</tbody>
      <tfoot>
        <tr><td colspan="3">Subtotal</td><td class="num">${money(ctx, o.subtotalCents)}</td></tr>
        <tr><td colspan="3">Shipping</td><td class="num">${money(ctx, o.shippingCents)}</td></tr>
        <tr class="total"><td colspan="3">Total</td><td class="num">${money(ctx, o.totalCents)}</td></tr>
      </tfoot>
    </table>
    ${o.status === "paid" ? shipForm(ctx, o, opts.input ?? { tracking: "", emailCustomer: true }) : ""}
    ${o.status === "shipped" ? trackingForm(ctx, o, opts.input ?? { tracking: o.tracking, emailCustomer: true }) : ""}
    ${o.note ? html`<div class="panel"><h2>Note from the customer</h2><p>${o.note}</p></div>` : ""}
    ${o.status === "paid" ? cancelForm(ctx, o) : ""}
  </div>
  <div class="panel">
    <h2>Ship to</h2>
    <pre class="address">${[o.name, o.addressLine1, o.addressLine2, `${o.postalCode} ${o.city}`, ctx.deps.config.country]
      .filter(Boolean)
      .join("\n")}</pre>
    <dl class="facts">
      <dt>Email</dt><dd><a href="mailto:${o.email}">${o.email}</a></dd>
      ${o.phone ? html`<dt>Phone</dt><dd>${o.phone}</dd>` : ""}
      <dt>Ordered</dt><dd>${formatDate(o.createdAt, locale)}</dd>
      ${o.paidAt ? html`<dt>Paid</dt><dd>${formatDate(o.paidAt, locale)}</dd>` : ""}
      ${o.shippedAt ? html`<dt>Shipped</dt><dd>${formatDate(o.shippedAt, locale)}</dd>` : ""}
      ${o.tracking ? html`<dt>Tracking</dt><dd>${trackingHtml(o.tracking)}</dd>` : ""}
      ${o.cancelledAt ? html`<dt>Cancelled</dt><dd>${formatDate(o.cancelledAt, locale)}</dd>` : ""}
      ${
        o.refundFailedAt
          ? html`<dt>Refund failed</dt><dd>${money(ctx, o.refundedCents ?? 0)} did not go back · ${formatDate(o.refundFailedAt, locale)}<br><code>${o.refundRef}</code></dd>`
          : o.refundedAt
            ? html`<dt>Refunded</dt><dd>${money(ctx, o.refundedCents ?? 0)} · ${formatDate(o.refundedAt, locale)}<br><code>${o.refundRef}</code></dd>`
            : ""
      }
      <dt>Payment</dt><dd>${o.paymentProvider}${o.paymentRef ? html` · <code>${o.paymentRef}</code>` : ""}</dd>
    </dl>
    <h2>Emails</h2>
    ${
      emails.length === 0
        ? html`<p class="hint">No emails yet.</p>`
        : html`<ul>${emails.map(
            (e) => html`<li>${e.subject} → ${e.to}: <strong>${e.status}</strong>${
              e.status === "failed"
                ? html` <form method="post" action="/admin/emails/${e.id}/retry" class="inline">${csrfField(ctx)}<button class="link">Send again</button></form>`
                : ""
            }${e.lastError && e.status !== "sent" ? html`<br><span class="hint">${e.lastError}</span>` : ""}</li>`,
          )}</ul>`
    }
  </div>
</div>`;
  return htmlResponse(
    adminPage(ctx, { title: `Order ${o.number}`, body, notice: opts.notice ?? null, error: opts.error ?? null }),
    opts.status ?? 200,
  );
}

function loadOrder(id: string | undefined, ctx: AdminCtx): Order {
  const order = /^\d+$/.test(id ?? "") ? getOrder(ctx.deps.db, Number(id)) : null;
  if (!order) throw new HttpError(404, "There is no such order.");
  return order;
}

export function registerOrderRoutes(router: AppRouter): void {
  router.get("/admin", guarded((ctx) => ordersPage(ctx)));

  router.get(
    "/admin/orders/:id",
    guarded((ctx, p) => {
      const notice = NOTICES[ctx.url.searchParams.get("msg") ?? ""] ?? null;
      return orderDetail(ctx, loadOrder(p.id, ctx), { notice });
    }),
  );

  router.post(
    "/admin/orders/:id/cancel",
    guarded(async (ctx, p, form) => {
      const order = loadOrder(p.id, ctx);
      // A second click after the first one finished: nothing more to do.
      if (order.status === "cancelled" && order.refundedAt) return redirect(`/admin/orders/${order.id}`);
      let done: Order;
      try {
        done = await cancelAndRefund(ctx.deps, order.id, { by: ctx.admin.email, emailCustomer: form?.get("email") === "1" });
      } catch (err) {
        if (!(err instanceof RefundError)) throw err;
        return orderDetail(ctx, getOrder(ctx.deps.db, order.id) ?? order, { error: err.message, status: err.status });
      }
      return redirect(`/admin/orders/${order.id}${done.status === "cancelled" ? "?msg=cancelled" : ""}`);
    }),
  );

  router.post(
    "/admin/orders/:id/ship",
    guarded((ctx, p, form) => {
      const { db, clock, config, log } = ctx.deps;
      const order = loadOrder(p.id, ctx);
      const emailCustomer = form?.get("email") === "1";
      const tracking = cleanTracking(form ? formString(form, "tracking") : "");
      const error = trackingError(tracking);
      if (error) return orderDetail(ctx, order, { error, status: 422, input: { tracking, emailCustomer } });
      const shipped = markShipped(db, order.id, { now: clock(), tracking }, (o) => {
        if (emailCustomer) enqueueEmail(db, { orderId: o.id, kind: "shipped", to: o.email, ...orderShipped(o, config), now: clock() });
      });
      if (!shipped) throw new HttpError(409, `Order ${order.number} is not waiting to ship.`);
      log.info(`Order ${order.number} shipped by ${ctx.admin.email}`);
      if (emailCustomer) flushOutbox(ctx.deps).catch((err) => log.error("email flush failed", errorInfo(err)));
      return redirect(`/admin/orders/${order.id}?msg=${emailCustomer ? "shipped-emailed" : "shipped"}`);
    }),
  );

  router.post(
    "/admin/orders/:id/tracking",
    guarded((ctx, p, form) => {
      const { db, clock, config, log } = ctx.deps;
      const order = loadOrder(p.id, ctx);
      const emailCustomer = form?.get("email") === "1";
      const tracking = cleanTracking(form ? formString(form, "tracking") : "");
      const error = trackingError(tracking);
      if (error) return orderDetail(ctx, order, { error, status: 422, input: { tracking, emailCustomer } });
      // No email when the tracking is removed: there is nothing to follow.
      const emailed = emailCustomer && tracking !== "";
      const result = changeTracking(db, order.id, tracking, (o, before) => {
        if (!emailed) return;
        // The outbox sends each kind of email once per order, so each change gets its own number.
        const earlier = db
          .prepare("SELECT COUNT(*) AS n FROM emails WHERE order_id = ? AND kind LIKE 'tracking:%'")
          .get(o.id) as { n: number };
        const mail = trackingChanged(o, config, before !== "");
        enqueueEmail(db, { orderId: o.id, kind: `tracking:${earlier.n + 1}`, to: o.email, ...mail, now: clock() });
      });
      if (result === "not-shipped") {
        throw new HttpError(409, `Order ${order.number} has not shipped, so it has no tracking to change.`);
      }
      if (result === "unchanged") return redirect(`/admin/orders/${order.id}?msg=tracking-same`);
      log.info(`Order ${order.number} tracking ${tracking ? "changed" : "removed"} by ${ctx.admin.email}`);
      if (emailed) flushOutbox(ctx.deps).catch((err) => log.error("email flush failed", errorInfo(err)));
      const msg = !tracking ? "tracking-removed" : emailed ? "tracking-emailed" : "tracking";
      return redirect(`/admin/orders/${order.id}?msg=${msg}`);
    }),
  );

  router.post(
    "/admin/emails/:id/retry",
    guarded((ctx, p) => {
      const row = ctx.deps.db.prepare("SELECT order_id FROM emails WHERE id = ?").get(Number(p.id)) as
        | { order_id: number | null }
        | undefined;
      if (!row) throw new HttpError(404, "There is no such email.");
      retryEmail(ctx.deps.db, Number(p.id));
      flushOutbox(ctx.deps).catch((err) => ctx.deps.log.error("email flush failed", errorInfo(err)));
      return redirect(row.order_id ? `/admin/orders/${row.order_id}` : "/admin");
    }),
  );
}
