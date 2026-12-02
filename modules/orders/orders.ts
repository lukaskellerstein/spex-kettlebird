import type { Db } from "@/modules/platform/db";

export type OrderStatus = "paid" | "shipped";

export interface OrderSummary {
  id: string;
  number: number;
  status: OrderStatus;
  customer_name: string;
  total_cents: number;
  currency: string;
  created_at: string;
  shipped_at: string | null;
}

export interface OrderLine {
  product_name: string;
  variant_label: string;
  unit_price_cents: number;
  quantity: number;
}

export interface OrderDetail extends OrderSummary {
  email: string;
  address_line: string;
  postal_code: string;
  city: string;
  country: string;
  shipping_cents: number;
  lines: OrderLine[];
}

const SUMMARY = `id, number, status, customer_name, total_cents, currency, created_at, shipped_at`;

/** New (paid, not yet shipped) orders list oldest first so the longest-waiting is packed first; shipped, newest first. */
export async function listOrders(db: Db, status: OrderStatus): Promise<OrderSummary[]> {
  const order = status === "paid" ? "created_at ASC" : "shipped_at DESC";
  return (await db.query<OrderSummary>(`SELECT ${SUMMARY} FROM orders WHERE status = $1 ORDER BY ${order}`, [status])).rows;
}

export async function getOrder(db: Db, id: string): Promise<OrderDetail | null> {
  if (!/^[0-9a-f-]{36}$/.test(id)) return null;
  const o = (await db.query<Omit<OrderDetail, "lines">>(`SELECT * FROM orders WHERE id = $1`, [id])).rows[0];
  if (!o) return null;
  const lines = (
    await db.query<OrderLine>(
      `SELECT product_name, variant_label, unit_price_cents, quantity FROM order_line WHERE order_id = $1 ORDER BY product_name`,
      [id],
    )
  ).rows;
  return { ...o, lines };
}

/** Idempotent: a second call leaves the first shipped date alone. */
export async function markShipped(db: Db, id: string): Promise<void> {
  await db.query(`UPDATE orders SET status = 'shipped', shipped_at = now() WHERE id = $1 AND status = 'paid'`, [id]);
}
