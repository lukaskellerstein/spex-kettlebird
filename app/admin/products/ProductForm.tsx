import type { AdminProduct, Kind } from "@/modules/catalog/catalog";
import { plainMoney } from "@/modules/platform/money";

export function ProductForm({
  action,
  kinds,
  product,
  withStock,
  withPrice = true,
}: {
  action: (form: FormData) => void | Promise<void>;
  kinds: Kind[];
  product?: AdminProduct;
  withStock?: boolean;
  withPrice?: boolean;
}) {
  return (
    <form action={action} encType="multipart/form-data">
      <label htmlFor="name">Name</label>
      <input id="name" name="name" required defaultValue={product?.name} />
      <label htmlFor="kind">Kind</label>
      <select id="kind" name="kind" defaultValue={product?.kind_id}>
        {kinds.map((k) => <option key={k.id} value={k.id}>{k.name}</option>)}
      </select>
      <label htmlFor="description">Short text</label>
      <textarea id="description" name="description" defaultValue={product?.description} />
      {withPrice && (
        <>
          <label htmlFor="price">Price{!product ? " (of the 100 g size for teas; add other sizes after saving)" : ""}</label>
          <input id="price" name="price" required inputMode="decimal" defaultValue={product ? plainMoney(product.price_cents) : ""} />
        </>
      )}
      {withStock && (
        <>
          <label htmlFor="stock">Stock</label>
          <input id="stock" name="stock" type="number" min={0} step={1} defaultValue={0} required />
        </>
      )}
      <label htmlFor="photo">Photo (JPEG, PNG or WebP, up to 2 MB)</label>
      {product?.photo_url && <p><img className="thumb" src={product.photo_url} alt="" /></p>}
      <input id="photo" name="photo" type="file" accept="image/jpeg,image/png,image/webp" />
      <p><button type="submit">Save</button></p>
    </form>
  );
}
