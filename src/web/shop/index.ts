import { listShopCatalog } from '../../catalog/index.ts';
import type { Db } from '../../db/index.ts';
import type { Router } from '../kernel/index.ts';
import { respond } from '../kernel/index.ts';
import { listingPage } from './listing-page.ts';

export type { ShopLayoutOptions } from './layout.ts';
export { errorPage, notFoundPage, shopLayout } from './layout.ts';
export { shopText } from './text.ts';

export type ShopDeps = { db: Db };

export function registerShopRoutes(router: Router, { db }: ShopDeps): void {
  router.get('/', () => respond.html(listingPage(listShopCatalog(db))), { label: 'shop' });
}
