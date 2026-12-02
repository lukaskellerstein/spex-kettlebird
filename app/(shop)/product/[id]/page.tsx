import { notFound } from "next/navigation";
import { getShopProduct, getShopVariantsOf } from "@/modules/catalog/storefront";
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
  const db = await getDb();
  const p = await getShopProduct(db, id);
  if (!p) notFound();
  const variants = await getShopVariantsOf(db, id);
  const money = (c: number) => formatMoney(c, shop.currency, shop.locale);
  const firstBuyable = variants.find((v) => v.available > 0);
  return (
    <>
      <h1>{p.name}</h1>
      {p.photo_url && <p><img style={{ maxWidth: "100%", maxHeight: 360, borderRadius: 6 }} src={p.photo_url} alt={p.name} /></p>}
      <p style={{ whiteSpace: "pre-line" }}>{p.description}</p>
      {error && <p className="error">{error}</p>}
      {p.sized ? (
        <form action={addItem.bind(null, id)}>
          <fieldset style={{ border: 0, padding: 0 }}>
            <legend><strong>Choose a size</strong> <span className="muted">(prices include VAT)</span></legend>
            {variants.map((v) => (
              <label key={v.variant_id} style={{ fontWeight: 400, display: "flex", gap: ".5rem", alignItems: "center" }}>
                <input type="radio" name="variant" value={v.variant_id} required disabled={v.available === 0} defaultChecked={v.variant_id === firstBuyable?.variant_id} style={{ width: "auto" }} />
                {v.label} — {money(v.price_cents)} <StockLabel available={v.available} />
              </label>
            ))}
          </fieldset>
          {firstBuyable && <p><button type="submit">Add to basket</button></p>}
        </form>
      ) : (
        <>
          <p>
            <strong>{money(p.price_cents)}</strong> <span className="muted">incl. VAT</span> <StockLabel available={p.available} />
          </p>
          {variants[0] && p.available > 0 && (
            <form action={addItem.bind(null, id)}>
              <input type="hidden" name="variant" value={variants[0].variant_id} />
              <button type="submit">Add to basket</button>
            </form>
          )}
        </>
      )}
    </>
  );
}
