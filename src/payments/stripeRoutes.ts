import type { AppRouter } from "../app.ts";
import { textResponse } from "../lib/http.ts";
import { getOrderByPaymentRef } from "../orders.ts";
import { refundFailed } from "./refund.ts";
import { eventStatus, refundFailure, verifyWebhook, type StripeSession } from "./stripe.ts";
import { applyPaymentStatus } from "./sync.ts";

/** Stripe calls this URL when a payment or a refund changes. Set it up in the Stripe dashboard. */
export function registerStripeRoutes(router: AppRouter, webhookSecret: string): void {
  router.post("/webhooks/stripe", async (ctx) => {
    const { deps } = ctx;
    const payload = Buffer.from(await ctx.req.arrayBuffer());
    const event = verifyWebhook(payload, ctx.req.headers.get("stripe-signature"), webhookSecret, deps.clock());
    if (!event) {
      deps.log.warn("Stripe webhook with a bad signature was refused");
      return textResponse("bad signature", 400);
    }
    const failure = refundFailure(event);
    if (failure) {
      refundFailed(deps, failure);
      return textResponse("ok");
    }
    const status = eventStatus(event);
    if (!status) return textResponse("ignored");
    const session = event.data.object as StripeSession;
    const order = getOrderByPaymentRef(deps.db, session.id);
    if (!order) {
      deps.log.warn(`Stripe webhook ${event.type} for an unknown session ${session.id}`);
      return textResponse("unknown session");
    }
    applyPaymentStatus(deps, order.id, status);
    return textResponse("ok");
  });
}
