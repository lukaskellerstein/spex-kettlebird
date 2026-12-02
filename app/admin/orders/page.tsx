import Link from "next/link";
import { requireOwner } from "@/modules/backoffice/guard";
import { listOrders } from "@/modules/orders/orders";
import { getDb } from "@/modules/platform/db";
import { formatMoney } from "@/modules/platform/money";
import { shop } from "@/modules/platform/config";

export const dynamic = "force-dynamic";

export default async function OrdersPage({ searchParams }: { searchParams: Promise<{ view?: string }> }) {
  await requireOwner();
  const { view } = await searchParams;
  const shipped = view === "shipped";
  const orders = await listOrders(await getDb(), shipped ? "shipped" : "paid");
  return (
    <>
      <h1>Orders</h1>
      <p className="row">
        <Link className={shipped ? "btn secondary" : "btn"} href="/admin/orders">New orders</Link>
        <Link className={shipped ? "btn" : "btn secondary"} href="/admin/orders?view=shipped">Shipped</Link>
      </p>
      {orders.length === 0 ? (
        <p className="muted">{shipped ? "Nothing shipped yet." : "No new orders."}</p>
      ) : (
        <table>
          <thead><tr><th>No.</th><th>{shipped ? "Shipped" : "Placed"}</th><th>Customer</th><th>Total</th></tr></thead>
          <tbody>
            {orders.map((o) => (
              <tr key={o.id}>
                <td><Link href={`/admin/orders/${o.id}`}>#{o.number}</Link></td>
                <td>{new Date((shipped ? o.shipped_at : o.created_at) as string).toLocaleString(shop.locale)}</td>
                <td>{o.customer_name}</td>
                <td>{formatMoney(o.total_cents, o.currency, shop.locale)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </>
  );
}
