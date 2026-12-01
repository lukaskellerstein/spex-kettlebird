import { getShopProduct, listShopCatalog } from '../../catalog/index.ts';
import type { Db } from '../../db/index.ts';
import { createMoneyFormat } from '../../lib/money.ts';
import type { StoreSettings } from '../../store/index.ts';
import { readStoreSettings } from '../../store/index.ts';
import type { Router } from '../kernel/index.ts';
import { respond } from '../kernel/index.ts';
import { listingPage } from './listing-page.ts';
import { productPage } from './product-page.ts';

export type { ShopLayoutOptions } from './layout.ts';
export { errorPage, notFoundPage, shopLayout } from './layout.ts';
export { productPath } from './listing-page.ts';
export { shopText } from './text.ts';

export type ShopDeps = { db: Db };

// Read on every request, so a new `init` shows on the next page. Boot refuses
// to serve without settings, so a missing row here is a bug.
function storeSettings(db: Db): StoreSettings {
  const settings = readStoreSettings(db);
  if (settings === undefined) throw new Error('store settings missing: run init before serving');
  return settings;
}

export function registerShopRoutes(router: Router, { db }: ShopDeps): void {
  router.get(
    '/',
    () => {
      const { locale } = storeSettings(db);
      return respond.html(listingPage(listShopCatalog(db, { locale })));
    },
    { label: 'shop' },
  );

  router.get(
    '/product/:slug',
    ({ params }) => {
      const product = getShopProduct(db, params.slug ?? '');
      if (product === undefined) return respond.notFound();
      const { currency, locale } = storeSettings(db);
      return respond.html(productPage(product, createMoneyFormat({ currency, locale })));
    },
    { label: 'shop' },
  );
}
