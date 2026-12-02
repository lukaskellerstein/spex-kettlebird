import { notFound } from "next/navigation";
import { requireOwner } from "@/modules/backoffice/guard";
import { getAdminProduct, listKinds } from "@/modules/catalog/catalog";
import { getDb } from "@/modules/platform/db";
import { saveProduct, saveStock, toggleHidden } from "../../actions";
import { ProductForm } from "../ProductForm";

export const dynamic = "force-dynamic";

export default async function EditProduct({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ error?: string; saved?: string }>;
}) {
  await requireOwner();
  const { id } = await params;
  const { error, saved } = await searchParams;
  const db = await getDb();
  const product = await getAdminProduct(db, id);
  if (!product) notFound();
  const kinds = await listKinds(db);
  return (
    <>
      <h1>{product.name}</h1>
      {saved && <p className="ok">Saved.</p>}
      {error && <p className="error">{error}</p>}
      <ProductForm action={saveProduct.bind(null, id)} kinds={kinds} product={product} />
      <h2>Stock</h2>
      <form action={saveStock.bind(null, id, product.variant_id)}>
        <label htmlFor="stock">Units in stock{product.held > 0 ? ` (${product.held} held by customers checking out)` : ""}</label>
        <input id="stock" name="stock" type="number" step={1} defaultValue={product.stock} required />
        <p><button type="submit">Save stock</button></p>
      </form>
      <h2>Visibility</h2>
      <p className="muted">{product.hidden ? "This product is hidden from the shop." : "This product is shown in the shop."}</p>
      <form action={toggleHidden.bind(null, id, !product.hidden)}>
        <button className="secondary" type="submit">{product.hidden ? "Show in shop" : "Hide from shop"}</button>
      </form>
    </>
  );
}
