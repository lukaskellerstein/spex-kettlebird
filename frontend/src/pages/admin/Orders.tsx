import { useCallback, useEffect, useState } from "react";
import { api, czk } from "../../api";
import { postJson } from "./send";

interface Order {
  id: number;
  created_at: number;
  name: string;
  email: string;
  street: string;
  city: string;
  postcode: string;
  lines: { name: string; size: number | null; unit_price: number; quantity: number }[];
  shipping: number;
  total: number;
}

export function Orders() {
  const [orders, setOrders] = useState<Order[]>();
  const [error, setError] = useState("");
  const load = useCallback(() => {
    api<Order[]>("/api/admin/orders").then(setOrders, (f: Error) => setError(f.message));
  }, []);
  useEffect(load, [load]);

  if (error) return <p className="error">{error}</p>;
  if (!orders) return <p>Loading…</p>;
  return (
    <>
      <h2>New orders</h2>
      {orders.length === 0 && <p>No paid orders are waiting to be shipped.</p>}
      {orders.map((order) => (
        <section key={order.id} aria-label={`Order ${order.id}`}>
          <h3>
            Order {order.id}, {new Date(order.created_at * 1000).toLocaleString("en-GB")}
          </h3>
          <p>
            {order.name}, {order.email}
            <br />
            {order.street}, {order.postcode} {order.city}
          </p>
          <ul>
            {order.lines.map((line, index) => (
              <li key={index}>
                {line.quantity} × {line.name}
                {line.size && `, ${line.size} g`}: {czk(line.unit_price * line.quantity)}
              </li>
            ))}
          </ul>
          <p>
            Shipping {czk(order.shipping)}, total {czk(order.total)}
          </p>
          <button
            onClick={() =>
              postJson(`/api/admin/orders/${order.id}/shipped`, {}).then(load, (f: Error) =>
                setError(f.message),
              )
            }
          >
            Mark shipped
          </button>
        </section>
      ))}
    </>
  );
}
