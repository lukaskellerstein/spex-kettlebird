import { useEffect, useState, type FormEvent } from "react";
import { useNavigate, useParams } from "react-router-dom";
import { api } from "../../api";
import { sendJson, type AdminProduct, type Entry } from "./send";

const KINDS = ["green", "black", "oolong", "herbal", "teaware"];

/** Until spec 006 only the 100 g size of a tea is edited. */
function sizesOf(kind: string): (number | null)[] {
  return kind === "teaware" ? [null] : [100];
}

interface Field {
  price: string; // in CZK, as typed
  stock: string;
}

function entryOf(size: number | null, field: Field | undefined, before?: Entry): Entry {
  const price = field?.price.trim() ?? "";
  const stock = Number(field?.stock || 0);
  return {
    size,
    price: price === "" ? null : Math.round(Number(price) * 100),
    // An untouched stock is not sent, so orders placed meanwhile are not undone.
    stock: before && before.stock === stock ? null : stock,
  };
}

function Editor({ product }: { product?: AdminProduct }) {
  const navigate = useNavigate();
  const [kind, setKind] = useState(product?.kind ?? "green");
  const [fields, setFields] = useState<Record<string, Field>>(() =>
    Object.fromEntries(
      (product?.variants ?? []).map((e) => [
        String(e.size),
        { price: e.price === null ? "" : String(e.price / 100), stock: String(e.stock) },
      ]),
    ),
  );
  const [photo, setPhoto] = useState<File>();
  const [error, setError] = useState("");
  const [saved, setSaved] = useState(product);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError("");
    const form = new FormData(event.currentTarget);
    const body = {
      name: form.get("name"),
      kind,
      description: form.get("description"),
      variants: sizesOf(kind).map((size) =>
        entryOf(
          size,
          fields[String(size)],
          saved?.variants.find((e) => e.size === size),
        ),
      ),
    };
    try {
      const result = saved
        ? await sendJson<AdminProduct>("PUT", `/api/admin/products/${saved.id}`, body)
        : await sendJson<AdminProduct>("POST", "/api/admin/products", body);
      setSaved(result); // a failed photo upload must not add the product twice
      if (photo) {
        await api(`/api/admin/products/${result.id}/photo`, {
          method: "PUT",
          headers: { "Content-Type": photo.type },
          body: photo,
        });
      }
      navigate("/admin");
    } catch (failure) {
      setError((failure as Error).message);
    }
  }

  const change = (size: number | null, part: Partial<Field>) =>
    setFields((all) => ({
      ...all,
      [String(size)]: { ...(all[String(size)] ?? { price: "", stock: "" }), ...part },
    }));

  return (
    <form onSubmit={submit}>
      <h2>{product ? `Change ${product.name}` : "Add a product"}</h2>
      <label>
        Name <input name="name" required maxLength={100} defaultValue={product?.name} />
      </label>
      <label>
        Kind{" "}
        <select value={kind} onChange={(e) => setKind(e.target.value)}>
          {KINDS.map((k) => (
            <option key={k}>{k}</option>
          ))}
        </select>
      </label>
      <label>
        Text{" "}
        <textarea
          name="description"
          required
          maxLength={2000}
          defaultValue={product?.description}
        />
      </label>
      {sizesOf(kind).map((size) => {
        const of = size ? ` for ${size} g` : "";
        return (
          <fieldset key={size ?? 0}>
            <legend>{size ? `${size} g` : "Price and stock"}</legend>
            <label>
              Price in CZK{of} (empty: not sold){" "}
              <input
                type="number"
                min="0.01"
                step="0.01"
                value={fields[String(size)]?.price ?? ""}
                onChange={(e) => change(size, { price: e.target.value })}
              />
            </label>
            <label>
              Stock{of}{" "}
              <input
                type="number"
                min="0"
                step="1"
                value={fields[String(size)]?.stock ?? ""}
                onChange={(e) => change(size, { stock: e.target.value })}
              />
            </label>
          </fieldset>
        );
      })}
      {product?.photo_url && <img src={product.photo_url} alt="Current photo" width={200} />}
      <label>
        Photo (JPEG, PNG or WebP, at most 5 MB){" "}
        <input
          type="file"
          accept="image/jpeg,image/png,image/webp"
          onChange={(e) => setPhoto(e.target.files?.[0])}
        />
      </label>
      {error && <p className="error">{error}</p>}
      <button>Save</button>
    </form>
  );
}

export function ProductForm() {
  const { id } = useParams();
  const [product, setProduct] = useState<AdminProduct>();
  const [error, setError] = useState("");
  const isNew = id === "new";

  useEffect(() => {
    if (isNew) return;
    api<AdminProduct>(`/api/admin/products/${encodeURIComponent(id ?? "")}`).then(
      setProduct,
      (failure: Error) => setError(failure.message),
    );
  }, [id, isNew]);

  if (isNew) return <Editor />;
  if (error) return <p className="error">{error}</p>;
  if (!product) return <p>Loading…</p>;
  return <Editor key={product.id} product={product} />;
}
