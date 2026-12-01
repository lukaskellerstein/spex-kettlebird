import { formatCzk } from './format.ts';

/** What shipping costs. Amounts in haléře (1 CZK = 100 haléřů). */
export type ShippingRule = {
  /** Charge per order, inside Czechia. */
  price: number;
  /** Shipping is free when the goods in the order cost more than this. */
  freeAbove: number;
};

/** Shipping for an order whose goods cost itemsTotal. The one place that decides it. */
export function shippingFor(itemsTotal: number, rule: ShippingRule): number {
  return itemsTotal > rule.freeAbove ? 0 : rule.price;
}

/** "99 Kč", or "zdarma" for free shipping. */
export function formatShipping(amount: number): string {
  return amount === 0 ? 'zdarma' : formatCzk(amount);
}

/** "Doprava stojí 99 Kč za objednávku. Při nákupu zboží nad 1 000 Kč je doprava zdarma." */
export function shippingRuleText(rule: ShippingRule): string {
  return `Doprava stojí ${formatCzk(rule.price)} za objednávku. Při nákupu zboží nad ${formatCzk(rule.freeAbove)} je doprava zdarma.`;
}
