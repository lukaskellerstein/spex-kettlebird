// Test helper: reads text and parts out of the store's HTML.
// The store's HTML is simple and fixed by contracts/store-page.md, so small
// regular expressions are enough. No DOM library needed.

const ENTITIES: Record<string, string> = {
  '&amp;': '&',
  '&lt;': '<',
  '&gt;': '>',
  '&quot;': '"',
  '&#39;': "'",
};

/** Decodes the 5 entities that hono/html makes. */
export function decode(text: string): string {
  return text.replace(/&(?:amp|lt|gt|quot|#39);/g, (entity) => ENTITIES[entity] ?? entity);
}

/**
 * The visible text of a fragment: no tags, entities decoded, runs of normal
 * white space made one space. A no-break space (U+00A0) stays as it is.
 */
export function textOf(fragment: string): string {
  return decode(fragment.replace(/<[^>]*>/g, ''))
    .replace(/[ \t\r\n]+/g, ' ')
    .trim();
}

/** The inner HTML of <main>. */
export function mainOf(page: string): string {
  const match = /<main>([\s\S]*)<\/main>/.exec(page);
  if (!match?.[1]) throw new Error('The page has no <main>.');
  return match[1];
}

/** The text of every heading of this level, in page order. */
export function headings(page: string, level: 1 | 2 | 3): string[] {
  const re = new RegExp(`<h${level}[^>]*>([\\s\\S]*?)</h${level}>`, 'g');
  return [...page.matchAll(re)].map((m) => textOf(m[1] ?? ''));
}

export type GroupSection = { code: string; html: string };

/** Every group section, in page order. */
export function sections(page: string): GroupSection[] {
  const re = /<section class="group" aria-labelledby="group-([a-z]+)">([\s\S]*?)<\/section>/g;
  return [...page.matchAll(re)].map((m) => ({ code: m[1] ?? '', html: m[2] ?? '' }));
}

/** The inner HTML of every product item in a fragment, in order. */
export function productItems(fragment: string): string[] {
  return [...fragment.matchAll(/<li class="product"[^>]*>([\s\S]*?)<\/li>/g)].map(
    (m) => m[1] ?? '',
  );
}

/** The product names (the <h3> texts) in a fragment, in order. */
export function productNames(fragment: string): string[] {
  return productItems(fragment).map((item) => headings(item, 3)[0] ?? '');
}

/** The product item with this name. */
export function productItem(page: string, name: string): string {
  const item = productItems(page).find((i) => headings(i, 3)[0] === name);
  if (item === undefined) throw new Error(`No product "${name}" on the page.`);
  return item;
}

/** The section that holds the product with this name. */
export function sectionOf(page: string, name: string): GroupSection | undefined {
  return sections(page).find((s) => productNames(s.html).includes(name));
}
