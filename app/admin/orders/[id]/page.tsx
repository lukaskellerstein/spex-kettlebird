import { notFound } from "next/navigation";
import { requireOwner } from "@/modules/backoffice/guard";
import { getOrder } from "@/modules/orders/orders";
import { getDb } from "@/modules/platform/db";
import { formatMoney } from "@/modules/platform/money";
import { shop } from "@/modules/platform/config";
import { shipOrder } from "../../actions";

export const dynamic = "force-dynamic";

export default async function OrderPage({ params }: { params: Promise<{ id: string }> }) {
  await requireOwner();
  const { id } = await params;
  const o = await getOrder(await getDb(), id);
  if (!o) notFound();
  const money = (c: number) => formatMoney(c, o.currency, shop.locale);
  return (
    <>
      <h1>Order #{o.number}</h1>
      <p>
        {o.status === "shipped" ? (
          <span className="tag">Shipped {new Date(o.shipped_at as string).toLocaleDateString(shop.locale)}</span>
        ) : (
          <span className="tag">Waiting to be shipped</span>
        )}
      </p>
      <h2>Pack</h2>
      <table>
        <thead><tr><th>Product</th><th>Qty</th><th>Price</th></tr></thead>
        <tbody>
          {o.lines.map((l, i) => (
            <tr key={i}>
              <td>{l.product_name}{l.variant_label && ` (${l.variant_label})`}</td>
              <td>{l.quantity}</td>
              <td>{money(l.unit_price_cents)}</td>
            </tr>
          ))}
          <tr><td colSpan={2}>Shipping</td><td>{money(o.shipping_cents)}</td></tr>
          <tr><th colSpan={2}>Total</th><th>{money(o.total_cents)}</th></tr>
        </tbody>
      </table>
      <h2>Send to</h2>
      <p>
        {o.customer_name}<br />
        {o.address_line}<br />
        {o.postal_code} {o.city}<br />
        {o.country}<br />
        <a href={`mailto:${o.email}`}>{o.email}</a>
      </p>
      {o.status === "paid" && (
        <form action={shipOrder.bind(null, o.id)}><button type="submit">Mark as shipped</button></form>
      )}
    </>
  );
}
