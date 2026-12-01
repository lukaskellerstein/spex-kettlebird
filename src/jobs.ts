import type { Deps } from "./context.ts";

/** Background work that runs every minute. */
export function startJobs(_deps: Deps): { stop(): void } {
  return { stop() {} };
}
