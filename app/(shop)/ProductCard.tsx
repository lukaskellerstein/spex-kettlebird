import Link from "next/link";
import type { ShopProduct } from "@/modules/catalog/storefront";
import { formatMoney } from "@/modules/platform/money";
import { shop } from "@/modules/platform/config";

export function StockLabel({ available }: { available: number }) {
  if (available === 0) return <span className="tag">Out of stock</span>;
  if (available <= 3) return <span className="tag">Only {available} left</span>;
  return <span className="tag">In stock</span>;
}

export function ProductGrid({ products }: { products: ShopProduct[] }) {
  if (products.length === 0) return <p className="muted">Nothing here yet.</p>;
  return (
    <div className="grid">
      {products.map((p) => (
        <Link key={p.id} href={`/product/${p.id}`} className="card">
          {p.photo_url ? <img src={p.photo_url} alt={p.name} /> : <div className="ph" />}
          <strong>{p.name}</strong>
          <span>{p.sized && "from "}{formatMoney(p.price_cents, shop.currency, shop.locale)}</span>
          <StockLabel available={p.available} />
        </Link>
      ))}
    </div>
  );
}
