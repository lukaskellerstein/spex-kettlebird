import { useState } from "react";
import { useParams } from "react-router-dom";
import { czk, useApi, type Product, type Variant } from "../api";
import { addOne } from "../basket";

function stockText(variant: Variant | undefined): string {
  return variant?.in_stock ? "In stock" : "Out of stock";
}

function Offer({ variants }: { variants: Variant[] }) {
  const [chosen, setChosen] = useState<number>();
  const [message, setMessage] = useState("");
  const variant =
    variants.find((v) => v.id === chosen) ?? variants.find((v) => v.in_stock) ?? variants[0];
  return (
    <>
      {variant?.size ? (
        <fieldset>
          <legend>Size</legend>
          {variants.map((v) => (
            <label key={v.id}>
              <input
                type="radio"
                name="size"
                checked={v.id === variant.id}
                onChange={() => {
                  setChosen(v.id);
                  setMessage("");
                }}
              />{" "}
              {v.size} g: {czk(v.price)}, {stockText(v)}
            </label>
          ))}
        </fieldset>
      ) : (
        <>
          {variant && <p>{czk(variant.price)}</p>}
          <p>{stockText(variant)}</p>
        </>
      )}
      <button
        disabled={!variant?.in_stock}
        onClick={() =>
          addOne(variant.id).then(setMessage, (failure: Error) => setMessage(failure.message))
        }
      >
        Add to basket
      </button>
      {message && <p role="status">{message}</p>}
    </>
  );
}

export function ProductPage() {
  const { id } = useParams();
  const { data, error } = useApi<Product>(`/api/products/${encodeURIComponent(id ?? "")}`);
  if (error) return <p className="error">{error.message}</p>;
  if (!data) return <p>Loading…</p>;
  return (
    <article>
      <h2>{data.name}</h2>
      {data.photo_url && <img src={data.photo_url} alt={data.name} />}
      <p>{data.description}</p>
      <Offer key={data.id} variants={data.variants} />
    </article>
  );
}
