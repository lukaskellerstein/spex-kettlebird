// The rules for a basket line (research B5, data-model.md). No HTTP, no SQL.
// The server makes every number the visitor reads. The stock count stays here.
import type { Product } from '../catalog/product.ts';
import { MAX_AMOUNT, type StoredLine } from './parse-basket.ts';

export type ViewLine = {
  /** The product of now (FR-012). */
  product: Product;
  /** After the clamp: never more than the stock while in stock (FR-020, FR-027). */
  amount: number;
  status: 'in-stock' | 'out-of-stock';
  /** Price of now × amount. None when out of stock (FR-026). */
  linePriceCzk?: number;
  /** True when this check lowered the amount. Shows the line note. */
  lowered: boolean;
};

export type BasketView = {
  /** The lines that still exist, in stored order. */
  lines: ViewLine[];
  /** The stored names of products that are gone (FR-028). An empty name stays empty. */
  dropped: string[];
  /** Sum of the line prices of in-stock lines (FR-009). */
  totalCzk: number;
  /** Sum of all amounts, out-of-stock lines too (FR-007). */
  count: number;
};

export type AddResult = {
  result: 'added' | 'at-limit' | 'out-of-stock' | 'unknown';
  /** The basket after the add. The checked input, except for `added`. */
  lines: StoredLine[];
  count: number;
  /** The product of the add, when it exists. */
  product?: Product;
};

/** Checks stored lines against the products of now. */
export function checkBasket(
  lines: readonly StoredLine[],
  products: readonly Product[],
): BasketView {
  const byId = new Map(products.map((p) => [p.id, p]));
  const view: BasketView = { lines: [], dropped: [], totalCzk: 0, count: 0 };
  for (const stored of lines) {
    const product = byId.get(stored.id);
    if (!product) {
      view.dropped.push(stored.name);
      continue;
    }
    if (product.stock < 1) {
      view.lines.push({ product, amount: stored.amount, status: 'out-of-stock', lowered: false });
      view.count += stored.amount;
      continue;
    }
    const amount = Math.min(stored.amount, product.stock);
    const linePriceCzk = product.priceCzk * amount;
    view.lines.push({
      product,
      amount,
      status: 'in-stock',
      linePriceCzk,
      lowered: amount < stored.amount,
    });
    view.totalCzk += linePriceCzk;
    view.count += amount;
  }
  return view;
}

/** The lines to store: id, amount, and the name of now. */
export function toStoredLines(view: BasketView): StoredLine[] {
  return view.lines.map((l) => ({ id: l.product.id, amount: l.amount, name: l.product.name }));
}

/** Puts one more of a product in the basket, after the checkBasket rules (research B5). */
export function addToBasket(
  lines: readonly StoredLine[],
  productId: number,
  products: readonly Product[],
): AddResult {
  const view = checkBasket(lines, products);
  const checked = toStoredLines(view);
  const product = products.find((p) => p.id === productId);
  if (!product) return { result: 'unknown', lines: checked, count: view.count };
  if (product.stock < 1) {
    return { result: 'out-of-stock', lines: checked, count: view.count, product };
  }
  const existing = checked.find((l) => l.id === productId);
  const have = existing?.amount ?? 0;
  // 999 is the top amount of a line (FR-021), even with more stock.
  if (have >= product.stock || have >= MAX_AMOUNT) {
    return { result: 'at-limit', lines: checked, count: view.count, product };
  }
  if (existing) {
    existing.amount += 1;
  } else {
    checked.push({ id: product.id, amount: 1, name: product.name });
  }
  return { result: 'added', lines: checked, count: view.count + 1, product };
}
