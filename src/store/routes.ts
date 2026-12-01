import type { AppRouter } from "../app.ts";
import type { Deps } from "../context.ts";
import { registerCatalogRoutes } from "./catalogPages.ts";
import { registerBasketRoutes } from "./basketPages.ts";

export function registerStoreRoutes(router: AppRouter, _deps: Deps): void {
  registerCatalogRoutes(router);
  registerBasketRoutes(router);
}
