import type { Db } from "@/modules/platform/db";

/**
 * Only `orders` creates orders (arch boundary). Called by checkout inside its transaction, with the
 * checkout row already locked; the unique provider_session_id makes a replay a no-op (AD-3).
 */
export async function createPaidOrder(
  t: Db,
  checkoutId: string,
  providerSessionId: string,
): Promise<{ orderId: string; created: boolean }> {
  const ins = await t.query<{ id: string }>(
    `INSERT INTO orders (source, status, provider_session_id, customer_name, email, address_line, postal_code, city, country,
                         currency, shipping_cents, total_cents)
     SELECT 'web', 'paid', $2, customer_name, email, address_line, postal_code, city, country, currency, shipping_cents, total_cents
     FROM checkout WHERE id = $1
     ON CONFLICT (provider_session_id) DO NOTHING
     RETURNING id`,
    [checkoutId, providerSessionId],
  );
  if (!ins.rows.length) {
    const existing = await t.query<{ id: string }>(`SELECT id FROM orders WHERE provider_session_id = $1`, [providerSessionId]);
    return { orderId: existing.rows[0].id, created: false };
  }
  const orderId = ins.rows[0].id;
  await t.query(
    `INSERT INTO order_line (order_id, variant_id, product_name, variant_label, unit_price_cents, quantity)
     SELECT $2, variant_id, product_name, variant_label, unit_price_cents, quantity FROM checkout_line WHERE checkout_id = $1`,
    [checkoutId, orderId],
  );
  return { orderId, created: true };
}
