import { formatPrice, isInStock, type Group, type Product } from './catalog.ts';

const ESCAPES: Record<string, string> = {
  '&': '&amp;',
  '<': '&lt;',
  '>': '&gt;',
  '"': '&quot;',
  "'": '&#39;',
};

/** Escapes text for safe use in HTML element content and quoted attributes. */
export function escapeHtml(value: unknown): string {
  return String(value).replace(/[&<>"']/g, (ch) => ESCAPES[ch]!);
}

const STYLE = `
  :root { --ink: #2b2a26; --muted: #6b675e; --paper: #faf7f0; --card: #fff; --line: #e6e0d2;
          --accent: #4f6f3a; --ok: #2f6b2f; --no: #9b2c2c; }
  * { box-sizing: border-box; }
  body { margin: 0; font-family: Georgia, "Times New Roman", serif; color: var(--ink); background: var(--paper); line-height: 1.5; }
  header { padding: 2rem 1.5rem 1rem; text-align: center; border-bottom: 1px solid var(--line); }
  header h1 { margin: 0; font-size: 2.2rem; color: var(--accent); }
  header p { margin: .25rem 0 0; color: var(--muted); }
  main { max-width: 1100px; margin: 0 auto; padding: 1rem 1.5rem 3rem; }
  section { margin-top: 2rem; }
  section h2 { font-size: 1.6rem; border-bottom: 2px solid var(--accent); padding-bottom: .25rem; }
  ul.products { list-style: none; padding: 0; margin: 0; display: grid; gap: 1.25rem;
                grid-template-columns: repeat(auto-fill, minmax(220px, 1fr)); }
  li.product { background: var(--card); border: 1px solid var(--line); border-radius: 8px; overflow: hidden; display: flex; flex-direction: column; }
  li.product img { width: 100%; aspect-ratio: 4 / 3; object-fit: cover; background: #efe9dc; display: block; }
  li.product .body { padding: .75rem 1rem 1rem; display: flex; flex-direction: column; gap: .35rem; flex: 1; }
  li.product h3 { margin: 0; font-size: 1.15rem; }
  li.product p.description { margin: 0; color: var(--muted); font-size: .95rem; flex: 1; }
  li.product .meta { display: flex; justify-content: space-between; align-items: baseline; margin-top: .5rem; }
  .price { font-weight: bold; font-size: 1.1rem; white-space: nowrap; }
  .stock { font-size: .9rem; }
  .stock.in { color: var(--ok); }
  .stock.out { color: var(--no); font-weight: bold; }
  li.product.out-of-stock img { opacity: .6; }
  footer { text-align: center; color: var(--muted); font-size: .85rem; padding: 2rem 1rem; border-top: 1px solid var(--line); }
`;

function layout(title: string, body: string): string {
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${escapeHtml(title)}</title>
<style>${STYLE}</style>
</head>
<body>
<header>
  <h1><a href="/" style="color: inherit; text-decoration: none">Kettlebird</a></h1>
  <p>Loose-leaf tea, teapots and cups</p>
</header>
<main>
${body}
</main>
<footer>Kettlebird — a small family tea business</footer>
</body>
</html>
`;
}

function renderProduct(product: Product): string {
  const inStock = isInStock(product);
  const stockText = inStock ? 'In stock' : 'Out of stock';
  return `    <li class="product${inStock ? '' : ' out-of-stock'}" data-product-id="${product.id}">
      <img src="/images/${escapeHtml(encodeURIComponent(product.image))}" alt="${escapeHtml(product.name)}" width="400" height="300" loading="lazy">
      <div class="body">
        <h3>${escapeHtml(product.name)}</h3>
        <p class="description">${escapeHtml(product.description)}</p>
        <div class="meta">
          <span class="price">${escapeHtml(formatPrice(product.priceHalere))}</span>
          <span class="stock ${inStock ? 'in' : 'out'}">${stockText}</span>
        </div>
      </div>
    </li>`;
}

function renderGroup(group: Group): string {
  const id = `group-${group.kind}`;
  return `<section class="group" data-kind="${escapeHtml(group.kind)}" aria-labelledby="${id}">
  <h2 id="${id}">${escapeHtml(group.label)}</h2>
  <ul class="products">
${group.products.map(renderProduct).join('\n')}
  </ul>
</section>`;
}

/** The home page: every non-empty group in order, with its products. */
export function renderCatalogPage(groups: Group[]): string {
  const body =
    groups.length === 0
      ? '<p>There are no products yet. Please come back soon.</p>'
      : groups.map(renderGroup).join('\n');
  return layout('Kettlebird — tea, teapots and cups', body);
}

export function renderNotFound(): string {
  return layout(
    'Page not found — Kettlebird',
    '<section><h2>Page not found</h2><p>We could not find that page. <a href="/">Back to the store</a>.</p></section>',
  );
}
