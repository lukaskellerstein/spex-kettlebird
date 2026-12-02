import { notFound } from "next/navigation";
import { listKinds } from "@/modules/catalog/catalog";
import { listShopProducts } from "@/modules/catalog/storefront";
import { getDb } from "@/modules/platform/db";
import { ProductGrid } from "../../ProductCard";

export default async function KindPage({ params }: { params: Promise<{ kind: string }> }) {
  const { kind } = await params;
  const db = await getDb();
  const k = (await listKinds(db)).find((x) => x.id === kind);
  if (!k) notFound();
  return (
    <>
      <h1>{k.name}</h1>
      <ProductGrid products={await listShopProducts(db, k.id)} />
    </>
  );
}
