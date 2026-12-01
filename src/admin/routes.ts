import type { AppRouter } from "../app.ts";
import type { Deps } from "../context.ts";
import { registerAuthRoutes } from "./authPages.ts";
import { registerLegalAdminRoutes } from "./legalPages.ts";
import { registerOrderRoutes } from "./orderPages.ts";
import { registerProductRoutes } from "./productPages.ts";
import { registerSettingsRoutes } from "./settingsPages.ts";

export function registerAdminRoutes(router: AppRouter, _deps: Deps): void {
  registerAuthRoutes(router);
  registerOrderRoutes(router);
  registerProductRoutes(router);
  registerSettingsRoutes(router);
  registerLegalAdminRoutes(router);
}
