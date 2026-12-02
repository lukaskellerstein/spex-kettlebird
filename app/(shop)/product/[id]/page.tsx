import { notFound } from "next/navigation";
import { getShopProduct } from "@/modules/catalog/storefront";
import { getDb } from "@/modules/platform/db";
import { formatMoney } from "@/modules/platform/money";
import { shop } from "@/modules/platform/config";
import { addItem } from "../../actions";
import { StockLabel } from "../../ProductCard";

export default async function ProductPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ error?: string }>;
}) {
  const { id } = await params;
  const { error } = await searchParams;
  const p = await getShopProduct(await getDb(), id);
  if (!p) notFound();
  return (
    <>
      <h1>{p.name}</h1>
      {p.photo_url && <p><img style={{ maxWidth: "100%", maxHeight: 360, borderRadius: 6 }} src={p.photo_url} alt={p.name} /></p>}
      <p style={{ whiteSpace: "pre-line" }}>{p.description}</p>
      <p>
        <strong>{formatMoney(p.price_cents, shop.currency, shop.locale)}</strong> <span className="muted">incl. VAT</span>{" "}
        <StockLabel available={p.available} />
      </p>
      {error && <p className="error">{error}</p>}
      {p.available > 0 && (
        <form action={addItem.bind(null, p.variant_id, p.id)}>
          <button type="submit">Add to basket</button>
        </form>
      )}
    </>
  );
}
