import { beforeEach, describe, expect, it } from "vitest";
import { createEmbeddedDb, type Db } from "@/modules/platform/db";
import { migrations } from "@/db/migrations";
import {
  CatalogError, addSize, createProduct, getAdminProduct, listVariants, setHidden, setStock, setVariantHidden, setVariantPrice, updateProduct,
} from "@/modules/catalog/catalog";
import { getShopProduct, getShopVariantsOf, listShopProducts } from "@/modules/catalog/storefront";
import { addToBasket, priceBasket, setQuantity } from "@/modules/checkout/basket";
import { CheckoutError, processProviderEvent, startCheckout } from "@/modules/checkout/checkout";
import { sendOrderConfirmation } from "@/modules/orders/confirmation";
import { getOrder } from "@/modules/orders/orders";
import { fakeProvider, signFake } from "@/modules/platform/payment";
import { outbox } from "@/modules/platform/mail";

let db: Db;
const anna = { name: "Anna", email: "anna@example.com", addressLine: "Teastr. 1", postalCode: "10115", city: "Berlin", country: "DE" };
const urls = { success: (id: string) => id, cancel: (id: string) => id };
const tea = (name = "Sencha") => createProduct(db, { kindId: "green", name, description: "", priceCents: 1000, stock: 4 });
const sizeId = async (productId: string, label: string) => (await listVariants(db, productId)).find((v) => v.label === label)!.id;

beforeEach(async () => {
  process.env.OWNER_EMAILS = "owner@example.com";
  outbox.length = 0;
  db = await createEmbeddedDb();
});

describe("migrating existing teas (owners story, criterion 1)", () => {
  it("turns each existing default variant into the 100 g size and leaves teaware unsized", async () => {
    const fresh = await createEmbeddedDb();
    // Rebuild the state before sizes existed: data at migration 004, then apply 005.
    await fresh.exec(`DELETE FROM schema_migration WHERE id = '005_sizes'; DROP INDEX variant_product_label_idx;`);
    await fresh.query(`UPDATE variant SET label = ''`);
    const t = await createProduct(fresh, { kindId: "green", name: "Old tea", description: "", priceCents: 700, stock: 3 });
    const w = await createProduct(fresh, { kindId: "teaware", name: "Old pot", description: "", priceCents: 4000, stock: 2 });
    await fresh.query(`UPDATE variant SET label = ''`);
    await fresh.query(
      `INSERT INTO orders (customer_name, email, address_line, postal_code, city, country, currency, total_cents, provider_session_id)
       VALUES ('A','a@x.de','s','1','c','DE','EUR',700,'cs_old')`,
    );
    await fresh.exec(migrations.find((m) => m.id === "005_sizes")!.sql);
    const tv = await fresh.query<{ label: string; price_cents: number; stock: number }>(`SELECT label, price_cents, stock FROM variant WHERE product_id = $1`, [t]);
    expect(tv.rows).toEqual([{ label: "100 g", price_cents: 700, stock: 3 }]);
    expect((await fresh.query<{ label: string }>(`SELECT label FROM variant WHERE product_id = $1`, [w])).rows).toEqual([{ label: "" }]);
    expect((await fresh.query(`SELECT 1 FROM orders`)).rows).toHaveLength(1);
  });
});

describe("owners manage sizes (criteria 2-5)", () => {
  it("gives each size its own price and stock; editing one leaves the others", async () => {
    const id = await tea();
    await addSize(db, id, "50 g", 600, 10);
    await addSize(db, id, "250 g", 2200, 2);
    const [s50, s100, s250] = await listVariants(db, id);
    expect([s50.label, s100.label, s250.label]).toEqual(["50 g", "100 g", "250 g"]);
    await setVariantPrice(db, s50.id, 650);
    await setStock(db, s250.id, 7);
    const after = await listVariants(db, id);
    expect(after.map((v) => [v.label, v.price_cents, v.stock])).toEqual([["50 g", 650, 10], ["100 g", 1000, 4], ["250 g", 2200, 7]]);
  });

  it("refuses a repeated size, an unknown size, and sizes on teapots and cups", async () => {
    const id = await tea();
    await expect(addSize(db, id, "100 g", 1, 1)).rejects.toThrow(/already has a 100 g/);
    await expect(addSize(db, id, "500 g", 1, 1)).rejects.toThrow(CatalogError);
    const pot = await createProduct(db, { kindId: "teaware", name: "Pot", description: "", priceCents: 4000, stock: 1 });
    await expect(addSize(db, pot, "50 g", 1, 1)).rejects.toThrow(/no sizes/);
    expect((await listVariants(db, pot))).toHaveLength(1);
    await expect(updateProduct(db, id, { kindId: "teaware", name: "x", description: "" })).rejects.toThrow(CatalogError);
  });

  it("refuses stock below a size's live holds or below zero, per size", async () => {
    const id = await tea();
    await addSize(db, id, "250 g", 2200, 5);
    const s100 = await sizeId(id, "100 g");
    const s250 = await sizeId(id, "250 g");
    await db.query(`INSERT INTO reservation (variant_id, quantity, expires_at) VALUES ($1, 3, now() + interval '30 minutes')`, [s250]);
    await expect(setStock(db, s250, 2)).rejects.toThrow(/3 units are held/);
    await setStock(db, s100, 0); // the 100 g size has no holds
    await expect(setStock(db, s100, -1)).rejects.toThrow(CatalogError);
  });

  it("hides one size while the others stay public", async () => {
    const id = await tea();
    await addSize(db, id, "50 g", 600, 3);
    await setVariantHidden(db, await sizeId(id, "50 g"), true);
    expect((await getShopVariantsOf(db, id)).map((v) => v.label)).toEqual(["100 g"]);
    expect((await getAdminProduct(db, id))!.name).toBe("Sencha");
  });

  it("gives teaware a single unlabelled variant that edits as before", async () => {
    const id = await createProduct(db, { kindId: "teaware", name: "Cup", description: "", priceCents: 900, stock: 6 });
    await updateProduct(db, id, { kindId: "teaware", name: "Cup", description: "", priceCents: 950 });
    const v = (await listVariants(db, id))[0];
    expect([v.label, v.price_cents]).toEqual(["", 950]);
    expect((await getAdminProduct(db, id))!.sized).toBe(false);
  });
});

describe("customers choose a size (criteria 1-2, 5)", () => {
  it("shows each size with its own price and stock, and lists the tea once, from the lowest price", async () => {
    const id = await tea();
    await addSize(db, id, "50 g", 600, 0);
    await addSize(db, id, "250 g", 2200, 2);
    expect((await getShopVariantsOf(db, id)).map((v) => [v.label, v.price_cents, v.available])).toEqual([["50 g", 600, 0], ["100 g", 1000, 4], ["250 g", 2200, 2]]);
    const list = await listShopProducts(db, "green");
    expect(list).toHaveLength(1);
    expect([list[0].price_cents, list[0].available, list[0].sized]).toEqual([600, 6, true]);
    expect((await getShopProduct(db, id))!.sized).toBe(true);
  });

  it("keeps the same tea in two sizes as two basket lines with their own prices", async () => {
    const id = await tea();
    await addSize(db, id, "250 g", 2200, 5);
    let items = await addToBasket(db, [], await sizeId(id, "100 g"));
    items = await addToBasket(db, items, await sizeId(id, "250 g"));
    const priced = await priceBasket(db, items);
    expect(priced.lines.map((l) => [l.label, l.price_cents])).toEqual([["100 g", 1000], ["250 g", 2200]]);
    expect(priced.subtotal_cents).toBe(3200);
    await expect(setQuantity(db, items, await sizeId(id, "100 g"), 5)).rejects.toThrow("Only 4 available.");
  });

  it("does not offer a hidden size or a hidden product", async () => {
    const id = await tea();
    await addSize(db, id, "50 g", 600, 3);
    const s50 = await sizeId(id, "50 g");
    await setVariantHidden(db, s50, true);
    await expect(addToBasket(db, [], s50)).rejects.toThrow();
    await setHidden(db, id, true);
    expect(await getShopProduct(db, id)).toBeNull();
  });
});

describe("buying a size (criteria 3-4)", () => {
  async function buy(variantId: string, qty: number, who = anna) {
    const r = await startCheckout(db, fakeProvider, await addToBasket(db, [], variantId, qty), who, urls);
    const c = (await db.query<{ provider_session_id: string; total_cents: number }>(`SELECT provider_session_id, total_cents FROM checkout WHERE id = $1`, [r.checkoutId])).rows[0];
    return { ...r, sessionId: c.provider_session_id, total: c.total_cents };
  }
  const confirm = (sessionId: string, checkoutId: string, amountCents: number) => {
    const raw = JSON.stringify({ kind: "paid", sessionId, checkoutId, amountCents });
    return fakeProvider.verifyWebhook(raw, signFake(raw))!;
  };

  it("names the size on the order line and drops only that size's stock", async () => {
    const id = await tea();
    await addSize(db, id, "250 g", 2200, 3);
    const s250 = await sizeId(id, "250 g");
    const r = await buy(s250, 1);
    expect(r.total).toBe(2200 + 500);
    await processProviderEvent(db, confirm(r.sessionId, r.checkoutId, r.total));
    const stocks = (await listVariants(db, id)).map((v) => [v.label, v.stock]);
    expect(stocks).toEqual([["100 g", 4], ["250 g", 2]]);
    const orderId = (await db.query<{ id: string }>(`SELECT id FROM orders`)).rows[0].id;
    const o = (await getOrder(db, orderId))!;
    expect(o.lines).toEqual([{ product_name: "Sencha", variant_label: "250 g", unit_price_cents: 2200, quantity: 1 }]);
    const mail = outbox.find((m) => m.to === "anna@example.com")!;
    expect(mail.text).toContain("Sencha (250 g)");
    expect(await sendOrderConfirmation(db, orderId)).toBe(false); // already sent
  });

  it("lets exactly one of two customers take the last unit of one size", async () => {
    const id = await tea();
    await addSize(db, id, "250 g", 2200, 1);
    const s250 = await sizeId(id, "250 g");
    const items = await addToBasket(db, [], s250);
    const res = await Promise.allSettled([
      startCheckout(db, fakeProvider, items, anna, urls),
      startCheckout(db, fakeProvider, items, { ...anna, name: "Bea" }, urls),
    ]);
    expect(res.filter((r) => r.status === "fulfilled")).toHaveLength(1);
    expect((res.find((r) => r.status === "rejected") as PromiseRejectedResult).reason).toBeInstanceOf(CheckoutError);
    // the other sizes are still free
    await startCheckout(db, fakeProvider, await addToBasket(db, [], await sizeId(id, "100 g"), 4), { ...anna, name: "Cy" }, urls);
  });

  it("sells an unsized teapot exactly as before", async () => {
    const pot = await createProduct(db, { kindId: "teaware", name: "Pot", description: "", priceCents: 4000, stock: 2 });
    const v = (await listVariants(db, pot))[0].id;
    const r = await buy(v, 1);
    await processProviderEvent(db, confirm(r.sessionId, r.checkoutId, r.total));
    expect((await listVariants(db, pot))[0].stock).toBe(1);
    expect((await getShopVariantsOf(db, pot)).map((x) => x.label)).toEqual([""]);
  });
});
