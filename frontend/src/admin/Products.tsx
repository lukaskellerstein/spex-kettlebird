import { useState } from "react";
import { Link } from "react-router-dom";
import { api, Product } from "../api";
import { errorText, KIND_ONE, money, sizeLabel } from "../text";
import { useAdminLoad } from "./useAdmin";

export default function Products() {
  const { data, error, reload } = useAdminLoad<Product[]>("/admin/products");
  const [failed, setFailed] = useState<string>();

  async function toggle(product: Product) {
    setFailed(undefined);
    try {
      await api(`/admin/products/${product.id}/visibility`, "POST", { hidden: !product.hidden });
    } catch (e) {
      setFailed(errorText(e));
    }
    reload();
  }

  return (
    <>
      <h1>Zboží</h1>
      <Link className="button primary" to="/admin/zbozi/nove">Přidat zboží</Link>
      {(failed || !!error) && <p className="error">{failed ?? errorText(error)}</p>}
      <div className="scroll">
        <table>
          <thead>
            <tr>
              <th>Název</th>
              <th>Druh</th>
              <th>Cena a zásoba</th>
              <th>V obchodě</th>
              <th />
            </tr>
          </thead>
          <tbody>
            {data?.map((p) => (
              <tr key={p.id} className={p.hidden ? "hidden-row" : ""}>
                <td>
                  <Link to={`/admin/zbozi/${p.id}`}>{p.name}</Link>
                </td>
                <td>{KIND_ONE[p.kind]}</td>
                <td>
                  {p.variants.map((v) => (
                    <div key={v.id}>
                      {sizeLabel(v.size_g)} {money(v.price)} · {v.stock} ks
                    </div>
                  ))}
                </td>
                <td>{p.hidden ? "Skryté" : "Ano"}</td>
                <td>
                  <button onClick={() => toggle(p)}>{p.hidden ? "Zobrazit" : "Skrýt"}</button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </>
  );
}
