import { beforeEach, describe, expect, it } from "vitest";
import { createEmbeddedDb, type Db } from "@/modules/platform/db";
import { createProduct, getAdminProduct, setHidden } from "@/modules/catalog/catalog";
import { getShopProduct, listShopProducts } from "@/modules/catalog/storefront";
import { BasketError, addToBasket, parseBasket, priceBasket, serializeBasket, setQuantity } from "@/modules/checkout/basket";

let db: Db;
const mk = (name: string, kindId: string, priceCents: number, stock: number) =>
  createProduct(db, { kindId, name, description: "", priceCents, stock });
const variantOf = async (id: string) => (await getAdminProduct(db, id))!.variant_id;

beforeEach(async () => {
  db = await createEmbeddedDb();
});

describe("browse (criteria 1-3)", () => {
  it("lists only visible products of the kind, with stock state", async () => {
    await mk("Sencha", "green", 1290, 5);
    await mk("Gyokuro", "green", 2500, 0);
    const hidden = await mk("Old green", "green", 900, 5);
    await mk("Assam", "black", 800, 5);
    await setHidden(db, hidden, true);
    const green = await listShopProducts(db, "green");
    expect(green.map((p) => p.name)).toEqual(["Gyokuro", "Sencha"]);
    expect(green.find((p) => p.name === "Gyokuro")!.available).toBe(0);
    expect(green.find((p) => p.name === "Sencha")!.available).toBe(5);
    expect(await listShopProducts(db)).toHaveLength(3);
  });

  it("returns nothing for a hidden product opened directly", async () => {
    const id = await mk("Secret", "green", 900, 5);
    expect(await getShopProduct(db, id)).not.toBeNull();
    await setHidden(db, id, true);
    expect(await getShopProduct(db, id)).toBeNull();
    expect(await getShopProduct(db, "garbage")).toBeNull();
  });

  it("subtracts live holds from what is shown as available", async () => {
    const id = await mk("Sencha", "green", 1290, 5);
    await db.query(`INSERT INTO reservation (variant_id, quantity, expires_at) VALUES ($1, 3, now() + interval '30 minutes')`, [await variantOf(id)]);
    expect((await getShopProduct(db, id))!.available).toBe(2);
  });
});

describe("basket (criterion 4)", () => {
  it("adds, changes, removes, and totals from stored prices", async () => {
    const a = await variantOf(await mk("Sencha", "green", 1290, 5));
    const b = await variantOf(await mk("Assam", "black", 800, 5));
    let items = await addToBasket(db, [], a);
    items = await addToBasket(db, items, b);
    items = await setQuantity(db, items, a, 2);
    let priced = await priceBasket(db, items);
    expect(priced.lines.map((l) => [l.name, l.quantity])).toEqual([["Sencha", 2], ["Assam", 1]]);
    expect(priced.subtotal_cents).toBe(2 * 1290 + 800);
    items = await setQuantity(db, items, b, 0);
    priced = await priceBasket(db, items);
    expect(priced.lines).toHaveLength(1);
  });

  it("survives a reload: the cookie round-trips and ignores junk", () => {
    const items = [{ v: "x", q: 2 }];
    expect(parseBasket(serializeBasket(items))).toEqual(items);
    expect(parseBasket("not json")).toEqual([]);
    expect(parseBasket(JSON.stringify([{ v: 1, q: 1 }, { v: "a", q: -3 }]))).toEqual([]);
  });

  it("refuses more than is available, naming the number", async () => {
    const a = await variantOf(await mk("Sencha", "green", 1290, 3));
    await expect(setQuantity(db, [], a, 4)).rejects.toThrow("Only 3 available.");
    const items = await addToBasket(db, [], a, 3);
    await expect(addToBasket(db, items, a)).rejects.toThrow(BasketError);
  });

  it("refuses out-of-stock and hidden items; hidden lines drop from an existing basket", async () => {
    const id = await mk("Gone", "green", 100, 0);
    await expect(addToBasket(db, [], await variantOf(id))).rejects.toThrow(/out of stock/);
    const id2 = await mk("Soon hidden", "green", 100, 4);
    const v2 = await variantOf(id2);
    const items = await addToBasket(db, [], v2);
    await setHidden(db, id2, true);
    expect((await priceBasket(db, items)).lines).toHaveLength(0);
    await expect(addToBasket(db, [], v2)).rejects.toThrow(BasketError);
  });
});
