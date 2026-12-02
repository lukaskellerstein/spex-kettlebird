import { useState } from "react";
import { AdminOrder, api, OrderStatus } from "../api";
import { dateTime, errorText, money, sizeLabel, STATUS_LABELS } from "../text";
import { useAdminLoad } from "./useAdmin";

export default function Orders() {
  const [status, setStatus] = useState<OrderStatus>("paid");
  const { data, error, reload } = useAdminLoad<AdminOrder[]>(`/admin/orders?status=${status}`);
  const [failed, setFailed] = useState<string>();

  async function ship(id: number) {
    if (!window.confirm(`Označit objednávku č. ${id} jako odeslanou?`)) return;
    setFailed(undefined);
    try {
      await api(`/admin/orders/${id}/ship`, "POST");
    } catch (e) {
      setFailed(errorText(e));
    }
    reload();
  }

  return (
    <>
      <h1>Objednávky</h1>
      <div className="tabs">
        {(Object.keys(STATUS_LABELS) as OrderStatus[])
          .sort((a, b) => Number(b === "paid") - Number(a === "paid"))
          .map((s) => (
            <button key={s} className={s === status ? "on" : ""} onClick={() => setStatus(s)}>
              {STATUS_LABELS[s]}
            </button>
          ))}
        <button onClick={reload}>Obnovit</button>
      </div>
      {(failed || !!error) && <p className="error">{failed ?? errorText(error)}</p>}
      {data?.length === 0 && <p>Žádné objednávky.</p>}
      {data?.map((order) => (
        <article key={order.id} className="order">
          <h2>
            Č. {order.id} <span className="muted">{dateTime(order.created_at)}</span>
          </h2>
          <address>
            {order.name}
            <br />
            {order.street}
            <br />
            {order.postcode} {order.city}
            <br />
            <a href={`mailto:${order.email}`}>{order.email}</a>
          </address>
          <ul>
            {order.items.map((i, n) => (
              <li key={n}>
                {i.quantity}× {i.product_name} {sizeLabel(i.size_g)}
              </li>
            ))}
          </ul>
          <p>
            Celkem {money(order.total)} (z toho doprava {money(order.shipping)})
          </p>
          {order.shipped_at && <p className="muted">Odesláno {dateTime(order.shipped_at)}</p>}
          {order.status === "paid" && (
            <button className="primary" onClick={() => ship(order.id)}>Označit jako odeslanou</button>
          )}
        </article>
      ))}
    </>
  );
}
