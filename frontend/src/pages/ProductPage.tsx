import { useParams } from "react-router-dom";
import { czk, useApi, type Product } from "../api";

export function ProductPage() {
  const { id } = useParams();
  const { data, error } = useApi<Product>(`/api/products/${encodeURIComponent(id ?? "")}`);
  if (error) return <p className="error">{error.message}</p>;
  if (!data) return <p>Loading…</p>;
  const variant = data.variants[0];
  return (
    <article>
      <h2>{data.name}</h2>
      {data.photo_url && <img src={data.photo_url} alt={data.name} />}
      <p>{data.description}</p>
      {variant && (
        <p>
          {czk(variant.price)}
          {variant.size && ` for ${variant.size} g`}
        </p>
      )}
      <p>{variant?.in_stock ? "In stock" : "Out of stock"}</p>
    </article>
  );
}
