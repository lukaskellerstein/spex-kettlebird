import type { Deps } from "./context.ts";
import { cancelOrder, getOrder, overdueOrders } from "./orders.ts";
import { flushOutbox } from "./email/outbox.ts";
import { applyPaymentStatus } from "./payments/sync.ts";
import { deleteExpiredSessions } from "./auth.ts";
import { errorInfo } from "./log.ts";

/**
 * Unpaid orders past their hold time: stop the payment, check one last time,
 * then cancel the order and give the stock back.
 */
export async function expireOrders(deps: Deps): Promise<void> {
  const { db, payments, log, clock } = deps;
  for (const order of overdueOrders(db, clock())) {
    if (order.paymentRef && order.paymentProvider === payments.name) {
      try {
        await payments.cancel(order.paymentRef);
      } catch {
        // The payment may be finished already. The status below tells.
      }
      try {
        applyPaymentStatus(deps, order.id, await payments.getStatus(order.paymentRef));
      } catch (err) {
        log.warn(`Could not check the payment for order ${order.number}. Will try again.`, errorInfo(err));
        continue;
      }
    }
    const fresh = getOrder(db, order.id);
    if (fresh && fresh.status === "pending" && fresh.expiresAt !== null) {
      if (cancelOrder(db, order.id, clock())) log.info(`Order ${order.number} expired without payment`);
    }
  }
}

/** Background work that runs every minute. */
export function startJobs(deps: Deps): { stop(): void } {
  const run = async () => {
    try {
      await expireOrders(deps);
      await flushOutbox(deps);
      deleteExpiredSessions(deps.db, deps.clock());
    } catch (err) {
      deps.log.error("background job failed", errorInfo(err));
    }
  };
  const timer = setInterval(run, 60_000);
  timer.unref();
  void run();
  return {
    stop() {
      clearInterval(timer);
    },
  };
}
