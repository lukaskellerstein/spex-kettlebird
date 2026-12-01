import type { AppRouter } from "../app.ts";
import type { Deps } from "../context.ts";
import { FakeProvider } from "../payments/fake.ts";
import { registerFakePaymentRoutes } from "../payments/fakeRoutes.ts";
import { registerCatalogRoutes } from "./catalogPages.ts";
import { registerBasketRoutes } from "./basketPages.ts";
import { registerCheckoutRoutes } from "./checkoutPages.ts";

export function registerStoreRoutes(router: AppRouter, deps: Deps): void {
  registerCatalogRoutes(router);
  registerBasketRoutes(router);
  registerCheckoutRoutes(router);
  if (deps.payments instanceof FakeProvider) registerFakePaymentRoutes(router, deps.payments);
}
