import { beforeEach, describe, expect, it } from "vitest";
import { createEmbeddedDb, type Db } from "@/modules/platform/db";
import { parseMoney, formatMoney } from "@/modules/platform/money";
import { checkPhoto } from "@/modules/platform/storage";
import { outbox } from "@/modules/platform/mail";
import {
  CatalogError, createProduct, getAdminProduct, listAdminProducts, setHidden, setStock, setVariantPrice, updateProduct,
} from "@/modules/catalog/catalog";
import { consumeLoginToken, createSession, ownerFromSession, requestLoginLink } from "@/modules/backoffice/auth";

let db: Db;
beforeEach(async () => {
  process.env.OWNER_EMAILS = "anna@example.com, Boris@Example.com";
  process.env.SESSION_SECRET = "test-secret";
  outbox.length = 0;
  db = await createEmbeddedDb();
});

const tea = { kindId: "green", name: "Sencha", description: "Grassy", priceCents: 1290, stock: 5 };

describe("sign-in by emailed link (criterion 1)", () => {
  it("signs in an owner once, and never again with the same link", async () => {
    await requestLoginLink(db, "ANNA@example.com");
    expect(outbox).toHaveLength(1);
    const token = /token=([\w-]+)/.exec(outbox[0].text)![1];
    expect(await consumeLoginToken(db, token)).toBe("anna@example.com");
    expect(await consumeLoginToken(db, token)).toBeNull();
  });
  it("sends nothing for a stranger", async () => {
    await requestLoginLink(db, "mallory@example.com");
    expect(outbox).toHaveLength(0);
  });
  it("rejects an expired link", async () => {
    await requestLoginLink(db, "anna@example.com");
    const token = /token=([\w-]+)/.exec(outbox[0].text)![1];
    await db.query(`UPDATE login_token SET expires_at = now() - interval '1 minute'`);
    expect(await consumeLoginToken(db, token)).toBeNull();
  });
});

describe("back office closed to others (criterion 2)", () => {
  it("accepts a signed owner session only", () => {
    const s = createSession("anna@example.com");
    expect(ownerFromSession(s.value)).toBe("anna@example.com");
    expect(ownerFromSession(undefined)).toBeNull();
    expect(ownerFromSession(s.value.slice(0, -2) + "xx")).toBeNull();
    expect(ownerFromSession(createSession("mallory@example.com").value)).toBeNull();
  });
  it("rejects an expired session and an owner removed from the allowlist", () => {
    const s = createSession("anna@example.com", Date.now() - 20 * 86400_000);
    expect(ownerFromSession(s.value)).toBeNull();
    const ok = createSession("anna@example.com");
    process.env.OWNER_EMAILS = "boris@example.com";
    expect(ownerFromSession(ok.value)).toBeNull();
  });
});

describe("products (criteria 3, 5, 7)", () => {
  it("creates a product with one default variant and edits it", async () => {
    const id = await createProduct(db, { ...tea, photoUrl: "/uploads/x.jpg" });
    let p = (await getAdminProduct(db, id))!;
    expect(p.price_cents).toBe(1290);
    expect(p.stock).toBe(5);
    expect(p.photo_url).toBe("/uploads/x.jpg");
    expect((await db.query(`SELECT 1 FROM variant WHERE product_id=$1`, [id])).rows).toHaveLength(1);
    await updateProduct(db, id, { kindId: "oolong", name: "Tieguanyin", description: "Floral" });
    await setVariantPrice(db, p.variant_id, 1500);
    p = (await getAdminProduct(db, id))!;
    expect([p.kind_id, p.name, p.price_cents, p.photo_url]).toEqual(["oolong", "Tieguanyin", 1500, "/uploads/x.jpg"]);
  });
  it("supports teapots and cups with a single default variant", async () => {
    const id = await createProduct(db, { ...tea, kindId: "teaware", name: "Cast iron pot" });
    expect((await getAdminProduct(db, id))!.kind_id).toBe("teaware");
  });
  it("hides and shows", async () => {
    const id = await createProduct(db, tea);
    await setHidden(db, id, true);
    expect((await listAdminProducts(db))[0].hidden).toBe(true);
    await setHidden(db, id, false);
    expect((await listAdminProducts(db))[0].hidden).toBe(false);
  });
  it("stores money exactly", () => {
    expect(parseMoney("12.90")).toBe(1290);
    expect(parseMoney("12,9")).toBe(1290);
    expect(parseMoney("0.1")).toBe(10);
    expect(parseMoney("-1")).toBeNull();
    expect(parseMoney("abc")).toBeNull();
    expect(formatMoney(1290, "EUR")).toContain("12.90");
  });
  it("refuses bad input", async () => {
    await expect(createProduct(db, { ...tea, name: " " })).rejects.toThrow(CatalogError);
    await expect(createProduct(db, { ...tea, kindId: "nope" })).rejects.toThrow(CatalogError);
    await expect(createProduct(db, { ...tea, stock: -1 })).rejects.toThrow(CatalogError);
  });
});

describe("photo limits (criterion 4)", () => {
  const jpg = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0, 0]);
  it("accepts JPEG, PNG and WebP", () => {
    expect(checkPhoto("image/jpeg", jpg).ok).toBe(true);
    expect(checkPhoto("image/png", new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0])).ok).toBe(true);
    const webp = new Uint8Array(16);
    webp.set([0x52, 0x49, 0x46, 0x46], 0);
    webp.set([0x57, 0x45, 0x42, 0x50], 8);
    expect(checkPhoto("image/webp", webp).ok).toBe(true);
  });
  it("refuses other types, disguised files and files over 2 MB", () => {
    expect(checkPhoto("image/gif", jpg).ok).toBe(false);
    expect(checkPhoto("image/jpeg", new Uint8Array([1, 2, 3, 4])).ok).toBe(false);
    const big = new Uint8Array(2 * 1024 * 1024 + 1);
    big.set([0xff, 0xd8, 0xff]);
    expect(checkPhoto("image/jpeg", big).ok).toBe(false);
  });
});

describe("stock edits (criterion 6)", () => {
  it("refuses stock below live holds, accepts at or above, never negative", async () => {
    const id = await createProduct(db, tea);
    const v = (await getAdminProduct(db, id))!.variant_id;
    await db.query(`INSERT INTO reservation (variant_id, quantity, expires_at) VALUES ($1, 2, now() + interval '30 minutes')`, [v]);
    await expect(setStock(db, v, 1)).rejects.toThrow(/2 units are held/);
    await setStock(db, v, 3);
    expect((await getAdminProduct(db, id))!.stock).toBe(3);
    await expect(setStock(db, v, -1)).rejects.toThrow(CatalogError);
  });
  it("ignores expired and released holds", async () => {
    const id = await createProduct(db, tea);
    const v = (await getAdminProduct(db, id))!.variant_id;
    await db.query(`INSERT INTO reservation (variant_id, quantity, expires_at) VALUES ($1, 4, now() - interval '1 minute')`, [v]);
    await db.query(`INSERT INTO reservation (variant_id, quantity, status, expires_at) VALUES ($1, 4, 'released', now() + interval '30 minutes')`, [v]);
    await setStock(db, v, 0);
    expect((await getAdminProduct(db, id))!.stock).toBe(0);
  });
});
