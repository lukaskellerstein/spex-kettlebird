import { config } from "./config.ts";
import type { BasketLine } from "./basket.ts";

export type Totals = {
  itemsHellers: number;
  shippingHellers: number;
  totalHellers: number;
};

/** Sum of the lines plus the flat shipping fee. Prices include VAT. */
export function orderTotals(lines: Pick<BasketLine, "priceHellers" | "quantity">[]): Totals {
  const itemsHellers = lines.reduce((s, l) => s + l.priceHellers * l.quantity, 0);
  const shippingHellers = config.shippingFeeHellers;
  return { itemsHellers, shippingHellers, totalHellers: itemsHellers + shippingHellers };
}
