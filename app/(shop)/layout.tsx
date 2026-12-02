import type { ReactNode } from "react";
import Link from "next/link";
import { cookies } from "next/headers";
import { listKinds } from "@/modules/catalog/catalog";
import { BASKET_COOKIE, parseBasket } from "@/modules/checkout/basket";
import { getDb } from "@/modules/platform/db";
import { shop } from "@/modules/platform/config";

export const dynamic = "force-dynamic";

export default async function ShopLayout({ children }: { children: ReactNode }) {
  const kinds = await listKinds(await getDb());
  const count = parseBasket((await cookies()).get(BASKET_COOKIE)?.value).reduce((n, i) => n + i.q, 0);
  return (
    <>
      <nav className="bar">
        <Link href="/"><strong>{shop.name}</strong></Link>
        {kinds.map((k) => <Link key={k.id} href={`/kind/${k.id}`}>{k.name}</Link>)}
        <span className="spacer" />
        <Link href="/basket">Basket{count > 0 ? ` (${count})` : ""}</Link>
      </nav>
      <main>{children}</main>
      <footer className="wrap muted">
        <Link href="/legal/terms">Terms</Link> · <Link href="/legal/privacy">Privacy</Link> ·{" "}
        <Link href="/legal/withdrawal">Withdrawal</Link>
        <p>Prices include VAT. We ship within {shop.country} only.</p>
      </footer>
    </>
  );
}
