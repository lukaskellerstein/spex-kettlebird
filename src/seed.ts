import type { Db } from "./db.ts";
import { createProduct, type KindId, type ProductInput } from "./catalog.ts";

function tea(name: string, kind: KindId, description: string, prices: [number, number, number], stock: [number, number, number]): ProductInput {
  return {
    name,
    kind,
    description,
    hidden: false,
    variants: [50, 100, 250].map((g, i) => ({ sizeGrams: g, priceCents: prices[i]!, stock: stock[i]! })),
  };
}

function ware(name: string, description: string, priceCents: number, stock: number): ProductInput {
  return { name, kind: "teaware", description, hidden: false, variants: [{ sizeGrams: null, priceCents, stock }] };
}

// Demo prices are in Kč (the store's default currency), as cents: 12900 = 129 Kč.
const DEMO: ProductInput[] = [
  tea("Sencha Kirishima", "green", "A bright Japanese green tea with a sweet, grassy taste.\n\nBrew at 70 °C for 1 minute.", [12900, 21900, 47900], [20, 15, 4]),
  tea("Dragon Well", "green", "Flat, pan-fired leaves from Hangzhou. Nutty and soft.\n\nBrew at 80 °C for 2 minutes.", [16900, 29900, 67900], [10, 8, 0]),
  tea("Assam Breakfast", "black", "Strong and malty. Good with a little milk.\n\nBrew at 95 °C for 4 minutes.", [9900, 17900, 37900], [30, 25, 10]),
  tea("Darjeeling First Flush", "black", "Light, flowery, and a little like muscat grapes.\n\nBrew at 90 °C for 3 minutes.", [19900, 36900, 82900], [6, 4, 2]),
  tea("Milk Oolong", "oolong", "Rolled leaves with a creamy, buttery smell.\n\nBrew at 90 °C for 3 minutes. You can brew the leaves three times.", [14900, 27900, 62900], [12, 9, 3]),
  tea("Peppermint", "herbal", "Whole peppermint leaves. Fresh, cool, no caffeine.\n\nBrew at 100 °C for 5 minutes.", [7900, 12900, 27900], [40, 30, 12]),
  tea("Rooibos Vanilla", "herbal", "Red bush from South Africa with real vanilla. Sweet and round, no caffeine.", [8900, 14900, 32900], [0, 0, 0]),
  ware("Kyusu Teapot", "A small Japanese clay teapot with a side handle and a fine steel filter. Holds 300 ml.", 114900, 3),
  ware("Glass Teapot", "Heat-proof glass with a removable filter. Holds 600 ml. Watch the leaves open.", 74900, 5),
  ware("Stoneware Cup", "A hand-glazed cup without a handle. Holds 150 ml.", 29900, 12),
];

/** Add demo products, but only into an empty store. Returns how many were added. */
export function seedDemoProducts(db: Db, now: Date): number {
  const count = (db.prepare("SELECT COUNT(*) AS n FROM products").get() as { n: number }).n;
  if (count > 0) return 0;
  for (const p of DEMO) createProduct(db, p, now.toISOString());
  return DEMO.length;
}
