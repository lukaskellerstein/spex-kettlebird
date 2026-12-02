import { useEffect } from "react";
import { Link, useParams } from "react-router-dom";
import { PublicOrder } from "../api";
import { useBasket } from "../basket";
import { useLoad } from "../hooks";
import { errorText, money, sizeLabel } from "../text";
import { Totals } from "./BasketPage";
import { LAST_ORDER } from "./CheckoutPage";

export default function OrderPage() {
  const { token = "" } = useParams();
  const { data: order, error, reload } = useLoad<PublicOrder>(`/orders/${encodeURIComponent(token)}`);
  const { clear } = useBasket();
  const status = order?.status;

  useEffect(() => {
    // Empty the basket once, and only after the money has arrived.
    if ((status === "paid" || status === "shipped") && localStorage.getItem(LAST_ORDER) === token) {
      localStorage.removeItem(LAST_ORDER);
      clear();
    }
  }, [status, token, clear]);

  useEffect(() => {
    if (status !== "pending_payment") return;
    const timer = setInterval(reload, 4000);
    return () => clearInterval(timer);
  }, [status, reload]);

  if (!order) return error ? <p className="error">{errorText(error)}</p> : <p>Načítám…</p>;
  return (
    <>
      {order.status === "paid" && (
        <>
          <h1>Děkujeme za objednávku</h1>
          <p>Platbu jsme přijali. Potvrzení posíláme na váš e-mail.</p>
        </>
      )}
      {order.status === "shipped" && <h1>Objednávka je na cestě</h1>}
      {order.status === "pending_payment" && (
        <>
          <h1>Čekáme na platbu</h1>
          {order.payment_url && <a className="button primary" href={order.payment_url}>Dokončit platbu</a>}
        </>
      )}
      {order.status === "cancelled" && (
        <>
          <h1>Platba neproběhla</h1>
          <p>
            Objednávka byla zrušena a nic jste nezaplatili. <Link to="/kosik">Zpět do košíku</Link>
          </p>
        </>
      )}
      <p>Číslo objednávky: {order.number}</p>
      <ul className="summary">
        {order.items.map((i, n) => (
          <li key={n}>
            {i.quantity}× {i.product_name} {sizeLabel(i.size_g)}
            <span>{money(i.quantity * i.unit_price)}</span>
          </li>
        ))}
      </ul>
      <Totals shipping={order.shipping} total={order.total} />
    </>
  );
}
