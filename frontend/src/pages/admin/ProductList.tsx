import { useCallback, useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { api, czk } from "../../api";
import { sendJson, type AdminProduct } from "./send";

export function ProductList() {
  const [products, setProducts] = useState<AdminProduct[]>();
  const [error, setError] = useState("");
  const fail = (failure: Error) => setError(failure.message);
  const load = useCallback(() => {
    api<AdminProduct[]>("/api/admin/products").then(setProducts, (f: Error) => setError(f.message));
  }, []);
  useEffect(load, [load]);

  if (error) return <p className="error">{error}</p>;
  if (!products) return <p>Loading…</p>;
  return (
    <>
      <h2>Products</h2>
      <Link to="/admin/products/new">Add a product</Link>
      <table>
        <tbody>
          {products.map((product) => (
            <tr key={product.id}>
              <td>
                <Link to={`/admin/products/${product.id}`}>{product.name}</Link>
              </td>
              <td>{product.kind}</td>
              <td>
                {product.variants.map((entry) => (
                  <div key={entry.size ?? 0}>
                    {entry.size && `${entry.size} g: `}
                    {entry.price === null ? "not sold" : czk(entry.price)}, {entry.stock} in stock
                  </div>
                ))}
              </td>
              <td>{product.hidden ? "Hidden" : "Visible"}</td>
              <td>
                <button
                  onClick={() =>
                    sendJson("PUT", `/api/admin/products/${product.id}/hidden`, {
                      hidden: !product.hidden,
                    }).then(load, fail)
                  }
                >
                  {product.hidden ? "Show" : "Hide"} {product.name}
                </button>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </>
  );
}
