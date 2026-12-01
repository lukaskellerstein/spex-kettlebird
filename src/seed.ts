import type { Db } from "./db.ts";
import { createProduct, type ProductInput } from "./catalog.ts";

const DEMO: ProductInput[] = [
  {
    name: "Sencha Kirishima",
    kind: "teaware",
    description: "A bright Japanese green tea with a sweet, grassy taste.\n\nBrew at 70 °C for 1 minute.",
    hidden: false,
    variants: [{ sizeGrams: null, priceCents: 850, stock: 20 }],
  },
];

/** Add demo products, but only into an empty store. Returns how many were added. */
export function seedDemoProducts(db: Db, now: Date): number {
  const count = (db.prepare("SELECT COUNT(*) AS n FROM products").get() as { n: number }).n;
  if (count > 0) return 0;
  for (const p of DEMO) createProduct(db, p, now.toISOString());
  return DEMO.length;
}
