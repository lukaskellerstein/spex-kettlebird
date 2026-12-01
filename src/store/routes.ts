import type { AppRouter } from "../app.ts";
import type { Deps } from "../context.ts";
import { FakeProvider } from "../payments/fake.ts";
import { registerFakePaymentRoutes } from "../payments/fakeRoutes.ts";
import { registerStripeRoutes } from "../payments/stripeRoutes.ts";
import { registerCatalogRoutes } from "./catalogPages.ts";
import { registerBasketRoutes } from "./basketPages.ts";
import { registerCheckoutRoutes } from "./checkoutPages.ts";
import { registerLegalRoutes } from "./legalPages.ts";

export function registerStoreRoutes(router: AppRouter, deps: Deps): void {
  registerCatalogRoutes(router);
  registerBasketRoutes(router);
  registerCheckoutRoutes(router);
  registerLegalRoutes(router);
  if (deps.payments instanceof FakeProvider) registerFakePaymentRoutes(router, deps.payments);
  if (deps.config.payment.provider === "stripe") registerStripeRoutes(router, deps.config.payment.webhookSecret);
}
