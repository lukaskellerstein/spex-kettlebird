import type { AppRouter } from "../app.ts";
import type { Deps } from "../context.ts";
import { registerAuthRoutes } from "./authPages.ts";
import { registerOrderRoutes } from "./orderPages.ts";

export function registerAdminRoutes(router: AppRouter, _deps: Deps): void {
  registerAuthRoutes(router);
  registerOrderRoutes(router);
}
