import { Link } from "react-router-dom";
import { Product } from "../api";
import { useLoad } from "../hooks";
import { errorText, KIND_LABELS, KINDS, money, sizeLabel } from "../text";

export const Photo = ({ src, alt }: { src: string | null | undefined; alt: string }) =>
  src ? <img className="photo" src={src} alt={alt} /> : <div className="photo" />;

export default function Catalogue() {
  const { data, error } = useLoad<Product[]>("/products");
  if (error) return <p className="error">{errorText(error)}</p>;
  if (!data) return <p>Načítám…</p>;
  if (!data.length) return <p>Zatím tu nic není. Brzy se vraťte.</p>;
  const groups = KINDS.map((kind) => ({ kind, items: data.filter((p) => p.kind === kind) })).filter(
    (g) => g.items.length,
  );
  return (
    <>
      {groups.map(({ kind, items }) => (
        <section key={kind}>
          <h2>{KIND_LABELS[kind]}</h2>
          <div className="grid">
            {items.map((p) => {
              const inStock = p.variants.some((v) => v.in_stock);
              const from = Math.min(...p.variants.map((v) => v.price));
              const first = p.variants.find((v) => v.price === from)!;
              return (
                <Link key={p.id} to={`/zbozi/${p.id}`} className="card">
                  <Photo src={p.photo_url} alt={p.name} />
                  <h3>{p.name}</h3>
                  <p>{p.description}</p>
                  <p className="price">
                    {p.variants.length > 1 ? `od ${money(from)} / ${sizeLabel(first.size_g)}` : money(from)}
                  </p>
                  <p className={inStock ? "stock yes" : "stock no"}>{inStock ? "Skladem" : "Vyprodáno"}</p>
                </Link>
              );
            })}
          </div>
        </section>
      ))}
    </>
  );
}
