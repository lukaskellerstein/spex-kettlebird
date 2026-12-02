import { useState } from "react";
import { useParams } from "react-router-dom";
import { czk, useApi, type Product } from "../api";
import { addOne } from "../basket";

export function ProductPage() {
  const { id } = useParams();
  const { data, error } = useApi<Product>(`/api/products/${encodeURIComponent(id ?? "")}`);
  const [message, setMessage] = useState("");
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
      <button
        disabled={!variant?.in_stock}
        onClick={() =>
          addOne(variant.id).then(setMessage, (failure: Error) => setMessage(failure.message))
        }
      >
        Add to basket
      </button>
      {message && <p role="status">{message}</p>}
    </article>
  );
}
