import type { Database } from './db.ts';

export type CatalogItem = {
  id: number;
  slug: string;
  name: string;
  description: string;
  priceCents: number;
  inStock: boolean;
  photoId: number | null;
};

export type CatalogGroup = {
  slug: string;
  name: string;
  items: CatalogItem[];
};

export type Photo = { contentType: string; data: Uint8Array };

type Row = {
  group_slug: string;
  group_name: string;
  id: number;
  slug: string;
  name: string;
  description: string;
  price_cents: number;
  stock: number;
  photo_id: number | null;
};

/**
 * Everything on the store page: the groups in their order, each with its
 * products by name. A group with no products is left out.
 */
export function listCatalog(db: Database): CatalogGroup[] {
  const rows = db
    .prepare(
      `SELECT c.slug AS group_slug, c.name AS group_name,
              p.id, p.slug, p.name, p.description, p.price_cents, p.stock, p.photo_id
         FROM categories c
         JOIN products p ON p.category_id = c.id
        ORDER BY c.position, p.name COLLATE NOCASE, p.id`,
    )
    .all() as Row[];

  const groups: CatalogGroup[] = [];
  for (const row of rows) {
    let group = groups.at(-1);
    if (group?.slug !== row.group_slug) {
      group = { slug: row.group_slug, name: row.group_name, items: [] };
      groups.push(group);
    }
    group.items.push({
      id: row.id,
      slug: row.slug,
      name: row.name,
      description: row.description,
      priceCents: row.price_cents,
      inStock: row.stock > 0,
      photoId: row.photo_id,
    });
  }
  return groups;
}

export function getPhoto(db: Database, id: number): Photo | undefined {
  const row = db.prepare('SELECT content_type, data FROM photos WHERE id = ?').get(id) as
    | { content_type: string; data: Uint8Array }
    | undefined;
  return row && { contentType: row.content_type, data: row.data };
}
