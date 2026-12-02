import Link from "next/link";
import { cookies } from "next/headers";
import { BASKET_COOKIE, parseBasket, priceBasket } from "@/modules/checkout/basket";
import { getDb } from "@/modules/platform/db";
import { formatMoney } from "@/modules/platform/money";
import { shop } from "@/modules/platform/config";
import { changeQuantity, removeItem } from "../actions";

export default async function BasketPage({ searchParams }: { searchParams: Promise<{ error?: string }> }) {
  const { error } = await searchParams;
  const basket = await priceBasket(await getDb(), parseBasket((await cookies()).get(BASKET_COOKIE)?.value));
  const money = (c: number) => formatMoney(c, shop.currency, shop.locale);
  return (
    <>
      <h1>Your basket</h1>
      {error && <p className="error">{error}</p>}
      {basket.lines.length === 0 ? (
        <p className="muted">Your basket is empty. <Link href="/">Browse the shop</Link>.</p>
      ) : (
        <>
          <table>
            <thead><tr><th>Item</th><th>Price</th><th>Quantity</th><th>Total</th><th></th></tr></thead>
            <tbody>
              {basket.lines.map((l) => (
                <tr key={l.variant_id}>
                  <td><Link href={`/product/${l.id}`}>{l.name}{l.label && ` (${l.label})`}</Link></td>
                  <td>{money(l.price_cents)}</td>
                  <td>
                    <form action={changeQuantity.bind(null, l.variant_id)} className="row">
                      <input name="quantity" type="number" min={0} step={1} defaultValue={l.quantity} style={{ width: "5rem" }} />
                      <button className="secondary" type="submit">Update</button>
                    </form>
                  </td>
                  <td>{money(l.line_cents)}</td>
                  <td><form action={removeItem.bind(null, l.variant_id)}><button className="secondary" type="submit">Remove</button></form></td>
                </tr>
              ))}
              <tr><th colSpan={3}>Items total (incl. VAT)</th><th colSpan={2}>{money(basket.subtotal_cents)}</th></tr>
            </tbody>
          </table>
          <p className="muted">Shipping is added at checkout.</p>
          <p><Link className="btn" href="/checkout">Go to checkout</Link></p>
        </>
      )}
    </>
  );
}
