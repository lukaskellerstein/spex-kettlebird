import { useState } from "react";
import { Link, useParams } from "react-router-dom";
import { Product } from "../api";
import { useBasket } from "../basket";
import { useLoad } from "../hooks";
import { errorText, KIND_ONE, money, sizeLabel } from "../text";
import { Photo } from "./Catalogue";

export default function ProductPage() {
  const { id } = useParams();
  const { data: product, error } = useLoad<Product>(`/products/${Number(id) || 0}`);
  const { add } = useBasket();
  const [chosen, setChosen] = useState<number>();
  const [added, setAdded] = useState(false);
  if (error) return <p className="error">{errorText(error)}</p>;
  if (!product) return <p>Načítám…</p>;
  const variant =
    product.variants.find((v) => v.id === chosen) ??
    product.variants.find((v) => v.in_stock) ??
    product.variants[0];
  return (
    <div className="detail">
      <Photo src={product.photo_url} alt={product.name} />
      <div>
        <p className="muted">{KIND_ONE[product.kind]}</p>
        <h1>{product.name}</h1>
        <p className="description">{product.description}</p>
        {variant.size_g && (
          <fieldset className="sizes">
            <legend>Velikost balení</legend>
            {product.variants.map((v) => (
              <label key={v.id} className={v.id === variant.id ? "on" : ""}>
                <input
                  type="radio"
                  name="size"
                  checked={v.id === variant.id}
                  onChange={() => {
                    setChosen(v.id);
                    setAdded(false);
                  }}
                />
                {sizeLabel(v.size_g)} · {money(v.price)}
                {!v.in_stock && <small> (vyprodáno)</small>}
              </label>
            ))}
          </fieldset>
        )}
        <p className="price big">{money(variant.price)}</p>
        <p className={variant.in_stock ? "stock yes" : "stock no"}>
          {variant.in_stock ? "Skladem" : "Vyprodáno"}
        </p>
        <button
          className="primary"
          disabled={!variant.in_stock}
          onClick={() => {
            add(variant.id);
            setAdded(true);
          }}
        >
          Do košíku
        </button>
        {added && (
          <p role="status">
            Přidáno. <Link to="/kosik">Přejít do košíku</Link>
          </p>
        )}
      </div>
    </div>
  );
}
