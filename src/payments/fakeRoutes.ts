// Pages of the pretend payment service. They exist only when PAYMENT_PROVIDER=fake.

import type { AppRouter } from "../app.ts";
import type { Ctx } from "../context.ts";
import { html } from "../lib/html.ts";
import { HttpError, htmlResponse, redirect } from "../lib/http.ts";
import { getOrderByPaymentRef } from "../orders.ts";
import { money, storePage } from "../views/layout.ts";
import type { FakeProvider } from "./fake.ts";
import { applyPaymentStatus } from "./sync.ts";

export function registerFakePaymentRoutes(router: AppRouter, fake: FakeProvider): void {
  const find = (ref: string) => {
    const p = fake.payments.get(ref);
    if (!p) throw new HttpError(404, "This test payment does not exist (the server restarted?).");
    return p;
  };

  router.get("/fake-pay/:ref", (ctx: Ctx, params) => {
    const p = find(params.ref!);
    const body = html`<section class="narrow panel">
  <h1>Test payment</h1>
  <p>This page stands in for the real payment service. No money moves.</p>
  <p>Order ${p.request.orderNumber} · <strong>${money(ctx, p.request.totalCents)}</strong></p>
  ${
    p.state === "open"
      ? html`<div class="actions">
    <form method="post" action="/fake-pay/${p.ref}/pay" class="inline"><button>Pay</button></form>
    <form method="post" action="/fake-pay/${p.ref}/cancel" class="inline"><button class="secondary">Cancel</button></form>
  </div>`
      : html`<p>This payment is ${p.state}.</p>`
  }
</section>`;
    return htmlResponse(storePage(ctx, { title: "Test payment", body }));
  });

  router.post("/fake-pay/:ref/pay", (ctx, params) => {
    const p = find(params.ref!);
    if (fake.pay(p.ref)) {
      const order = getOrderByPaymentRef(ctx.deps.db, p.ref);
      if (order) applyPaymentStatus(ctx.deps, order.id, { state: "paid", amountCents: p.request.totalCents, currency: p.request.currency });
    }
    return redirect(p.request.successUrl);
  });

  router.post("/fake-pay/:ref/cancel", (_ctx, params) => {
    const p = find(params.ref!);
    return redirect(p.request.cancelUrl);
  });
}
