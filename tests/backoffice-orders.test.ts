import { beforeEach, describe, expect, it } from "vitest";
import { createEmbeddedDb, type Db } from "@/modules/platform/db";
import { getOrder, listOrders, markShipped } from "@/modules/orders/orders";

let db: Db;

async function seedOrder(name: string, createdAt: string): Promise<string> {
  const o = await db.query<{ id: string }>(
    `INSERT INTO orders (customer_name, email, address_line, postal_code, city, country, currency, shipping_cents, total_cents, created_at, provider_session_id)
     VALUES ($1, 'c@example.com', 'Teastr. 1', '10115', 'Berlin', 'DE', 'EUR', 500, 3080, $2, $3) RETURNING id`,
    [name, createdAt, `cs_${name}`],
  );
  await db.query(
    `INSERT INTO order_line (order_id, product_name, unit_price_cents, quantity) VALUES ($1, 'Sencha', 1290, 2)`,
    [o.rows[0].id],
  );
  return o.rows[0].id;
}

beforeEach(async () => {
  db = await createEmbeddedDb();
});

describe("owner order handling", () => {
  it("lists new orders first, switching to shipped (criterion 1)", async () => {
    const a = await seedOrder("Anna", "2026-12-01T10:00:00Z");
    await seedOrder("Bea", "2026-12-02T10:00:00Z");
    expect((await listOrders(db, "paid")).map((o) => o.customer_name)).toEqual(["Anna", "Bea"]);
    expect(await listOrders(db, "shipped")).toHaveLength(0);
    await markShipped(db, a);
    expect((await listOrders(db, "paid")).map((o) => o.customer_name)).toEqual(["Bea"]);
    expect((await listOrders(db, "shipped")).map((o) => o.customer_name)).toEqual(["Anna"]);
  });

  it("shows lines, address, email and total (criterion 2)", async () => {
    const id = await seedOrder("Anna", "2026-12-01T10:00:00Z");
    const o = (await getOrder(db, id))!;
    expect(o.lines).toEqual([{ product_name: "Sencha", variant_label: "", unit_price_cents: 1290, quantity: 2 }]);
    expect([o.address_line, o.postal_code, o.city, o.country, o.email, o.total_cents]).toEqual([
      "Teastr. 1", "10115", "Berlin", "DE", "c@example.com", 3080,
    ]);
    expect(await getOrder(db, "not-an-id")).toBeNull();
  });

  it("marks shipped once with a date; again changes nothing (criterion 3)", async () => {
    const id = await seedOrder("Anna", "2026-12-01T10:00:00Z");
    await markShipped(db, id);
    const first = (await getOrder(db, id))!;
    expect(first.status).toBe("shipped");
    expect(first.shipped_at).toBeTruthy();
    await new Promise((r) => setTimeout(r, 20));
    await markShipped(db, id);
    expect((await getOrder(db, id))!.shipped_at).toEqual(first.shipped_at);
  });
});
