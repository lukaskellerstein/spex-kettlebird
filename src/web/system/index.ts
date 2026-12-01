import type { Db } from '../../db/index.ts';
import type { Router } from '../kernel/index.ts';
import { registerPhotoRoutes } from './photos.ts';

export { photoUrl } from './photos.ts';

export type SystemDeps = { db: Db };

// The system face: anonymous routes, each with its own check.
export function registerSystemRoutes(router: Router, { db }: SystemDeps): void {
  registerPhotoRoutes(router, { db });
}
