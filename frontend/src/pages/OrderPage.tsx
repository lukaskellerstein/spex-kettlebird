import { useParams } from "react-router-dom";
import { czk, useApi } from "../api";

interface OrderState {
  status: "awaiting_payment" | "paid" | "failed" | "expired";
  total: number;
  payment_url: string | null;
}

const TEXT = {
  awaiting_payment: "Your order is saved and awaits payment.",
  paid: "Thank you. Your order is paid, and we sent you a confirmation by email.",
  failed: "The payment failed, so the order was not accepted. You can order again.",
  expired: "The order was not paid in time and has expired. You can order again.",
};

export function OrderPage() {
  const { token } = useParams();
  const { data, error } = useApi<OrderState>(`/api/orders/${encodeURIComponent(token ?? "")}`);
  if (error) return <p className="error">{error.message}</p>;
  if (!data) return <p>Loading…</p>;
  return (
    <>
      <h2>Your order</h2>
      <p>{TEXT[data.status]}</p>
      <p>Total: {czk(data.total)}</p>
      {data.payment_url && <a href={data.payment_url}>Pay now</a>}
    </>
  );
}
