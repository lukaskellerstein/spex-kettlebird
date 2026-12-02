import { FormEvent, useState } from "react";
import { Link, useLocation, useNavigate, useParams } from "react-router-dom";
import { api, ApiError, Kind, Product } from "../api";
import { errorText, isTea, KIND_ONE, KINDS, parseCrowns, sizeLabel } from "../text";
import { useAdminLoad, useExpired } from "./useAdmin";

export default function ProductFormPage() {
  const { id } = useParams();
  return id ? <Existing key={id} id={Number(id) || 0} /> : <ProductForm key="new" />;
}

function Existing({ id }: { id: number }) {
  const { data, error, reload } = useAdminLoad<Product>(`/admin/products/${id}`);
  if (error) return <p className="error">{errorText(error)}</p>;
  if (!data) return <p>Načítám…</p>;
  // When the server holds something new, rebuild the form from it.
  return <ProductForm key={JSON.stringify(data)} product={data} onReload={reload} />;
}

type Props = { product?: Product; onReload?: () => void };

function ProductForm({ product, onReload }: Props) {
  const navigate = useNavigate();
  const expired = useExpired();
  const location = useLocation();
  const [kind, setKind] = useState<Kind>(product?.kind ?? "green");
  // Kept with the address, so that rebuilding the form does not lose the message.
  const { error, saved } = (location.state ?? {}) as { error?: string; saved?: boolean };
  const say = (state: { error?: string; saved?: boolean } | null) => navigate(".", { replace: true, state });
  const [busy, setBusy] = useState(false);
  const sizes = isTea(kind) ? [50, 100, 250] : [null];
  // An existing tea cannot become a cup, nor the other way round.
  const kinds = product ? KINDS.filter((k) => isTea(k) === isTea(product.kind)) : KINDS;
  const current = (size: number | null) => product?.variants.find((v) => v.size_g === size);

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    say(null);
    const variants = [];
    for (const size of sizes) {
      const price = parseCrowns(String(form.get(`price-${size}`)));
      if (price === null) return say({ error: "Cenu zadejte v korunách, například 149 nebo 149,50." });
      variants.push({
        size_g: size,
        price,
        stock: Number(form.get(`stock-${size}`)),
        stock_was: current(size)?.stock,
      });
    }
    const body = { kind, name: form.get("name"), description: form.get("description"), variants };
    const photo = form.get("photo") as File;
    const show = form.get("show") === "on";
    setBusy(true);
    let id = product?.id;
    try {
      if (id) await api(`/admin/products/${id}`, "PUT", body);
      else id = (await api<{ id: number }>("/admin/products", "POST", body)).id;
      if (photo.size) {
        const upload = new FormData();
        upload.set("file", photo);
        await api(`/admin/products/${id}/photo`, "POST", upload);
      }
      await api(`/admin/products/${id}/visibility`, "POST", { hidden: !show });
      if (product) {
        say({ saved: true });
        onReload?.();
      } else navigate(`/admin/zbozi/${id}`, { state: { saved: true } });
    } catch (e) {
      if (e instanceof ApiError && e.status === 401) return expired();
      // A new product may already exist: go to it so a retry does not add a twin.
      if (!product && id) navigate(`/admin/zbozi/${id}`, { state: { error: errorText(e) } });
      else {
        say({ error: errorText(e) });
        if (e instanceof ApiError && e.code !== "stock_changed") onReload?.();
      }
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <p>
        <Link to="/admin/zbozi">← Zpět na seznam</Link>
      </p>
      <h1>{product ? product.name : "Nové zboží"}</h1>
      {error && <p className="error" role="alert">{error}</p>}
      {saved && <p className="ok" role="status">Uloženo.</p>}
      <form className="form" onSubmit={save}>
        <label>
          Druh
          <select value={kind} onChange={(e) => setKind(e.target.value as Kind)}>
            {kinds.map((k) => (
              <option key={k} value={k}>{KIND_ONE[k]}</option>
            ))}
          </select>
        </label>
        <label>
          Název
          <input name="name" required maxLength={200} defaultValue={product?.name} />
        </label>
        <label>
          Krátký popis
          <textarea name="description" required maxLength={2000} rows={4} defaultValue={product?.description} />
        </label>
        {sizes.map((size) => (
          <fieldset key={String(size)} className="variant">
            <legend>{sizeLabel(size) || "Kus"}</legend>
            <label>
              Cena (Kč){size && ` ${sizeLabel(size)}`}
              <input
                name={`price-${size}`}
                required
                inputMode="decimal"
                defaultValue={current(size) ? String(current(size)!.price / 100).replace(".", ",") : ""}
              />
            </label>
            <label>
              Zásoba (ks){size && ` ${sizeLabel(size)}`}
              <input
                name={`stock-${size}`}
                type="number"
                min={0}
                max={1000000}
                required
                defaultValue={current(size)?.stock ?? 0}
              />
            </label>
          </fieldset>
        ))}
        {product?.photo_url && <img className="photo small" src={product.photo_url} alt={product.name} />}
        <label>
          {product?.photo_url ? "Nahradit fotku" : "Fotka"} (JPG, PNG, WebP)
          <input name="photo" type="file" accept="image/jpeg,image/png,image/webp" />
        </label>
        <label className="check">
          <input name="show" type="checkbox" defaultChecked={product ? !product.hidden : true} />
          Zobrazit v obchodě
        </label>
        <button className="primary" disabled={busy}>{busy ? "Ukládám…" : "Uložit"}</button>
      </form>
    </>
  );
}
