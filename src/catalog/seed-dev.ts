import type { Db } from '../db/index.ts';
import { tx } from '../db/index.ts';
import type { CategorySlug } from './listing.ts';
import { addPhoto } from './photos.ts';
import type { Rgb } from './seed-png.ts';
import { solidPng } from './seed-png.ts';

type SeedProduct = {
  kind: CategorySlug;
  slug: string;
  name: string;
  shortText: string;
  // The colour of the product's generated photo; one per product.
  colour: Rgb;
  priceMinor: number;
  stock: number;
  hidden?: boolean;
};

// Development data: every kind has a visible product, one visible product is
// out of stock, and one product is hidden. Each product has one unit with an
// empty size label (sizes come in E05), a one-sentence text and a photo.
const seedProducts: readonly SeedProduct[] = [
  {
    kind: 'green',
    slug: 'sencha-kagoshima',
    name: 'Sencha Kagoshima',
    shortText: 'A bright, grassy steamed green tea from the south of Kyushu.',
    colour: [122, 158, 70],
    priceMinor: 1290,
    stock: 12,
  },
  {
    kind: 'green',
    slug: 'dragon-well',
    name: 'Dragon Well',
    shortText: 'Flat, pan-fired leaves from Hangzhou with a soft, nutty taste.',
    colour: [168, 181, 98],
    priceMinor: 1590,
    stock: 0,
  },
  {
    kind: 'black',
    slug: 'assam-tgfop',
    name: 'Assam TGFOP',
    shortText: 'A malty, full-bodied black tea that takes milk well.',
    colour: [120, 62, 34],
    priceMinor: 990,
    stock: 20,
  },
  {
    kind: 'black',
    slug: 'darjeeling-first-flush',
    name: 'Darjeeling First Flush',
    shortText: 'Light and floral, picked in the first spring days of the Himalayan season.',
    colour: [176, 120, 60],
    priceMinor: 1890,
    stock: 6,
  },
  {
    kind: 'black',
    slug: 'lapsang-souchong',
    name: 'Lapsang Souchong',
    shortText: 'Smoked over pinewood fires for a deep, campfire aroma.',
    colour: [70, 45, 35],
    priceMinor: 1190,
    stock: 4,
    hidden: true,
  },
  {
    kind: 'oolong',
    slug: 'tie-guan-yin',
    name: 'Tie Guan Yin',
    shortText: 'A rolled Fujian oolong with an orchid scent and a creamy finish.',
    colour: [100, 140, 90],
    priceMinor: 1690,
    stock: 8,
  },
  {
    kind: 'oolong',
    slug: 'oriental-beauty',
    name: 'Oriental Beauty',
    shortText: 'A honeyed Taiwanese oolong made from leaves the leafhoppers have nibbled.',
    colour: [190, 130, 70],
    priceMinor: 2190,
    stock: 3,
  },
  {
    kind: 'herbal',
    slug: 'rooibos-vanilla',
    name: 'Rooibos Vanilla',
    shortText: 'Caffeine-free South African rooibos with natural vanilla.',
    colour: [178, 74, 46],
    priceMinor: 890,
    stock: 15,
  },
  {
    kind: 'herbal',
    slug: 'chamomile-blossom',
    name: 'Chamomile Blossom',
    shortText: 'Whole chamomile flowers for a calm cup in the evening.',
    colour: [232, 200, 90],
    priceMinor: 790,
    stock: 9,
  },
  {
    kind: 'teaware',
    slug: 'cast-iron-teapot',
    name: 'Cast Iron Teapot',
    shortText: 'A heavy enamelled teapot that keeps tea hot for a long time.',
    colour: [55, 58, 62],
    priceMinor: 4900,
    stock: 2,
  },
  {
    kind: 'teaware',
    slug: 'porcelain-cup-pair',
    name: 'Porcelain Cup Pair',
    shortText: 'Two thin white porcelain cups for tasting tea.',
    colour: [226, 230, 236],
    priceMinor: 2400,
    stock: 5,
  },
];

// The seed photos' size in pixels.
const photoWidth = 480;
const photoHeight = 360;

function addSeedPhoto(db: Db, productId: number, seed: SeedProduct): void {
  const added = addPhoto(db, productId, solidPng(photoWidth, photoHeight, seed.colour));
  if (!added.ok) throw new Error(`seed photo refused for ${seed.slug}: ${added.reason}`);
}

// In one transaction: adds each seed product that no product's slug matches,
// with its unit, text and photo; for a seed slug that exists, fills an empty
// short text and adds a photo when it has none. `filled` counts the existing
// products that got either.
export function seedDevCatalog(db: Db): { added: number; filled: number } {
  const findProduct = db.prepare('SELECT id, short_text FROM products WHERE slug = ?');
  const hasPhoto = db.prepare('SELECT 1 FROM photos WHERE product_id = ? LIMIT 1');
  const insertProduct = db.prepare(
    `INSERT INTO products (category_id, slug, name, short_text, hidden)
     VALUES ((SELECT id FROM categories WHERE slug = ?), ?, ?, ?, ?)`,
  );
  const insertUnit = db.prepare(
    "INSERT INTO sellable_units (product_id, size_label, price_minor, stock) VALUES (?, '', ?, ?)",
  );
  const fillText = db.prepare("UPDATE products SET short_text = ? WHERE id = ? AND short_text = ''");

  return tx(db, () => {
    let added = 0;
    let filled = 0;
    for (const seed of seedProducts) {
      const existing = findProduct.get(seed.slug) as { id: number; short_text: string } | undefined;
      if (existing === undefined) {
        const { lastInsertRowid } = insertProduct.run(
          seed.kind,
          seed.slug,
          seed.name,
          seed.shortText,
          seed.hidden === true ? 1 : 0,
        );
        const productId = Number(lastInsertRowid);
        insertUnit.run(productId, seed.priceMinor, seed.stock);
        addSeedPhoto(db, productId, seed);
        added += 1;
        continue;
      }
      let changed = false;
      if (existing.short_text === '') {
        fillText.run(seed.shortText, existing.id);
        changed = true;
      }
      if (hasPhoto.get(existing.id) === undefined) {
        addSeedPhoto(db, existing.id, seed);
        changed = true;
      }
      if (changed) filled += 1;
    }
    return { added, filled };
  });
}
