import { listShopProducts } from "@/modules/catalog/storefront";
import { getDb } from "@/modules/platform/db";
import { shop } from "@/modules/platform/config";
import { ProductGrid } from "./ProductCard";

export default async function Home() {
  const products = await listShopProducts(await getDb());
  return (
    <>
      <h1>{shop.name}</h1>
      <p className="muted">Loose-leaf tea, teapots and cups from a small family shop.</p>
      <ProductGrid products={products} />
    </>
  );
}
