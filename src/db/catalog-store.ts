// Reads the catalog from the data file.
import type { GroupCode } from '../catalog/groups.ts';
import type { PhotoType, Product, ProductPhoto } from '../catalog/product.ts';
import type { DatabaseSync } from './database.ts';

export type CatalogStore = {
  listProducts(): Product[];
  getPhoto(id: number): ProductPhoto | undefined;
};

export function createCatalogStore(db: DatabaseSync): CatalogStore {
  // The list never reads the photo bytes (research R5).
  const list = db.prepare(`
    SELECT p.id, p.group_code, p.name, p.short_text, p.price_czk, p.stock,
           ph.product_id IS NOT NULL AS has_photo
    FROM product p
    LEFT JOIN product_photo ph ON ph.product_id = p.id
    ORDER BY p.id
  `);
  const photo = db.prepare('SELECT mime_type, bytes FROM product_photo WHERE product_id = ?');

  return {
    listProducts() {
      return list.all().map((row) => ({
        id: Number(row.id),
        groupCode: row.group_code as GroupCode,
        name: String(row.name),
        shortText: String(row.short_text),
        priceCzk: Number(row.price_czk),
        stock: Number(row.stock),
        hasPhoto: row.has_photo === 1,
      }));
    },
    getPhoto(id) {
      const row = photo.get(id);
      if (!row) return undefined;
      return { mimeType: row.mime_type as PhotoType, bytes: row.bytes as Uint8Array };
    },
  };
}
