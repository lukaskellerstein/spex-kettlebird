import Link from "next/link";
import { requireOwner } from "@/modules/backoffice/guard";
import { listAdminProducts, listKinds } from "@/modules/catalog/catalog";
import { getDb } from "@/modules/platform/db";
import { formatMoney } from "@/modules/platform/money";
import { shop } from "@/modules/platform/config";

export const dynamic = "force-dynamic";

export default async function ProductsPage() {
  await requireOwner();
  const db = await getDb();
  const [products, kinds] = await Promise.all([listAdminProducts(db), listKinds(db)]);
  const kindName = new Map(kinds.map((k) => [k.id, k.name]));
  return (
    <>
      <div className="row"><h1>Products</h1><Link className="btn" href="/admin/products/new">Add a product</Link></div>
      {products.length === 0 ? (
        <p className="muted">No products yet. Add your first tea.</p>
      ) : (
        <table>
          <thead><tr><th></th><th>Name</th><th>Kind</th><th>Price</th><th>Stock</th><th>Status</th></tr></thead>
          <tbody>
            {products.map((p) => (
              <tr key={p.id}>
                <td>{p.photo_url ? <img className="thumb" src={p.photo_url} alt="" /> : <div className="thumb" />}</td>
                <td><Link href={`/admin/products/${p.id}`}>{p.name}</Link></td>
                <td>{kindName.get(p.kind_id)}</td>
                <td>{formatMoney(p.price_cents, shop.currency, shop.locale)}</td>
                <td>{p.stock}{p.held > 0 && <span className="muted"> ({p.held} held)</span>}</td>
                <td>{p.hidden ? <span className="tag">Hidden</span> : <span className="tag">Visible</span>}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </>
  );
}
