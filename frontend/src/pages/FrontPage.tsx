import { Link } from "react-router-dom";
import { czk, useApi, type KindGroup, type Product } from "../api";

const KIND_TITLES: Record<string, string> = {
  green: "Green tea",
  black: "Black tea",
  oolong: "Oolong tea",
  herbal: "Herbal tea",
  teaware: "Teaware",
};

function summary(product: Product): string {
  if (product.variants.length === 0) return "Out of stock";
  const lowest = czk(Math.min(...product.variants.map((v) => v.price)));
  const price = product.variants.length > 1 ? `from ${lowest}` : lowest;
  return product.variants.some((v) => v.in_stock) ? price : `${price} · Out of stock`;
}

export function FrontPage() {
  const { data, error } = useApi<KindGroup[]>("/api/products");
  if (error) return <p className="error">{error.message}</p>;
  if (!data) return <p>Loading…</p>;
  return (
    <>
      {data.map((group) => (
        <section key={group.kind} aria-label={KIND_TITLES[group.kind]}>
          <h2>{KIND_TITLES[group.kind]}</h2>
          <ul className="grid">
            {group.products.map((product) => (
              <li key={product.id}>
                <Link to={`/products/${product.id}`}>
                  {product.photo_url && <img src={product.photo_url} alt="" />}
                  <div>{product.name}</div>
                </Link>
                <div>{summary(product)}</div>
              </li>
            ))}
          </ul>
        </section>
      ))}
    </>
  );
}
