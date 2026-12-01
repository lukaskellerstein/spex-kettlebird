// One thing that Kettlebird sells: a tea, a teapot, or a cup (data-model.md → Product).
import type { GroupCode } from './groups.ts';

export type Product = {
  id: number;
  groupCode: GroupCode;
  name: string;
  shortText: string;
  /** Whole korunas. For a tea: one 100 g pack. Else: one item. */
  priceCzk: number;
  /** Packs or items on hand. Never shown to visitors as a number (FR-011). */
  stock: number;
  hasPhoto: boolean;
};

export type PhotoType = 'image/jpeg' | 'image/png' | 'image/webp';

export type ProductPhoto = {
  mimeType: PhotoType;
  bytes: Uint8Array;
};

export type StockMark = {
  text: 'In stock' | 'Out of stock';
  className: 'stock-in' | 'stock-out';
};

/** The stock mark in words (FR-008, FR-010). Visitors never see the count (FR-011). */
export function stockMark(stock: number): StockMark {
  return stock >= 1
    ? { text: 'In stock', className: 'stock-in' }
    : { text: 'Out of stock', className: 'stock-out' };
}
