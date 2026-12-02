import { notFound } from "next/navigation";
import { requireOwner } from "@/modules/backoffice/guard";
import { getAdminProduct, listKinds, listVariants } from "@/modules/catalog/catalog";
import { SIZES } from "@/modules/catalog/sizes";
import { getDb } from "@/modules/platform/db";
import { plainMoney } from "@/modules/platform/money";
import { addSizeAction, saveProduct, saveSize, saveStock, toggleHidden, toggleSizeHidden } from "../../actions";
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
  const [kinds, variants] = await Promise.all([listKinds(db), listVariants(db, id)]);
  const missing = SIZES.filter((s) => !variants.some((v) => v.label === s));
  return (
    <>
      <h1>{product.name}</h1>
      {saved && <p className="ok">Saved.</p>}
      {error && <p className="error">{error}</p>}
      <ProductForm action={saveProduct.bind(null, id)} kinds={kinds} product={product} withPrice={!product.sized} />

      {product.sized ? (
        <>
          <h2>Sizes</h2>
          <p className="muted">Each size has its own price and stock.</p>
          <table>
            <thead><tr><th>Size</th><th>Price</th><th>Stock</th><th></th></tr></thead>
            <tbody>
              {variants.map((v) => (
                <tr key={v.id}>
                  <td>{v.label} {v.hidden && <span className="tag">Hidden</span>}</td>
                  <td colSpan={2}>
                    <form action={saveSize.bind(null, id, v.id)} className="row">
                      <input name="price" aria-label={`Price ${v.label}`} inputMode="decimal" defaultValue={plainMoney(v.price_cents)} style={{ width: "6rem" }} required />
                      <input name="stock" aria-label={`Stock ${v.label}`} type="number" step={1} defaultValue={v.stock} style={{ width: "6rem" }} required />
                      {v.held > 0 && <span className="muted">({v.held} held)</span>}
                      <button type="submit">Save</button>
                    </form>
                  </td>
                  <td>
                    <form action={toggleSizeHidden.bind(null, id, v.id, !v.hidden)}>
                      <button className="secondary" type="submit">{v.hidden ? "Show" : "Hide"}</button>
                    </form>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          {missing.length > 0 && (
            <>
              <h3>Add a size</h3>
              <form action={addSizeAction.bind(null, id)} className="row">
                <select name="size" aria-label="Size" style={{ width: "8rem" }}>
                  {missing.map((s) => <option key={s} value={s}>{s}</option>)}
                </select>
                <input name="price" aria-label="Price of the new size" placeholder="Price" inputMode="decimal" style={{ width: "7rem" }} required />
                <input name="stock" aria-label="Stock of the new size" placeholder="Stock" type="number" min={0} step={1} defaultValue={0} style={{ width: "6rem" }} required />
                <button type="submit">Add size</button>
              </form>
            </>
          )}
        </>
      ) : (
        <>
          <h2>Stock</h2>
          <form action={saveStock.bind(null, id, product.variant_id)}>
            <label htmlFor="stock">Units in stock{product.held > 0 ? ` (${product.held} held by customers checking out)` : ""}</label>
            <input id="stock" name="stock" type="number" step={1} defaultValue={product.stock} required />
            <p><button type="submit">Save stock</button></p>
          </form>
        </>
      )}

      <h2>Visibility</h2>
      <p className="muted">{product.hidden ? "This product is hidden from the shop." : "This product is shown in the shop."}</p>
      <form action={toggleHidden.bind(null, id, !product.hidden)}>
        <button className="secondary" type="submit">{product.hidden ? "Show in shop" : "Hide from shop"}</button>
      </form>
    </>
  );
}
