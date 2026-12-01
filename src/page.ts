// The store page: the whole HTML document, rendered on the server from the products
// (contracts/store-page.md). No script, nothing from another site (D7).

import { GROUPS } from "./catalog.ts";
import type { Group, Product } from "./catalog.ts";

// The price text: the whole number of koruna, one space, CZK, with no mark between the
// thousands: "109 CZK", "1290 CZK".
export function formatPrice(priceCzk: number): string {
  return `${priceCzk} CZK`;
}

// HTML-escapes & < > " and ' so a value is safe in text and in an attribute (D7).
export function escapeHtml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

const STYLE = `
body { font-family: system-ui, sans-serif; margin: 0 auto; max-width: 72rem; padding: 1rem; color: #222; }
h1 { margin: 0 0 1rem; }
section { margin-bottom: 2rem; }
section > div { display: grid; grid-template-columns: repeat(auto-fill, minmax(14rem, 1fr)); gap: 1rem; }
article { border: 1px solid #ddd; border-radius: 0.5rem; padding: 0.75rem; }
article img { display: block; width: 100%; height: auto; aspect-ratio: 1; object-fit: contain; }
article h3 { margin: 0.5rem 0 0.25rem; }
article p { margin: 0.25rem 0; }
p[data-price] { font-weight: bold; }
`;

// The Add to basket form of a product in stock (002 contracts/basket-page.md).
function renderAddForm(product: Product): string {
  return [
    `<form method="post" action="/basket/add">`,
    `<input type="hidden" name="id" value="${escapeHtml(String(product.id))}">`,
    `<button>Add to basket</button>`,
    `</form>`,
  ].join("\n");
}

function renderProduct(product: Product): string {
  const name = escapeHtml(product.name);
  const stock = product.stock >= 1 ? "In stock" : "Out of stock";
  return [
    `<article data-product="${name}">`,
    `<img src="/photos/${escapeHtml(product.photo)}" alt="${name}">`,
    `<h3>${name}</h3>`,
    `<p data-text>${escapeHtml(product.text)}</p>`,
    `<p data-price>${escapeHtml(formatPrice(product.priceCzk))}</p>`,
    `<p data-stock>${stock}</p>`,
    ...(product.stock >= 1 ? [renderAddForm(product)] : []),
    `</article>`,
  ].join("\n");
}

function renderGroup(group: Group, products: readonly Product[]): string {
  const inGroup = products
    .filter((product) => product.group === group)
    .sort((a, b) => a.name.localeCompare(b.name, "en"));
  const name = escapeHtml(group);
  return [
    `<section data-group="${name}">`,
    `<h2>${name}</h2>`,
    `<div>`,
    ...inGroup.map(renderProduct),
    `</div>`,
    `</section>`,
  ].join("\n");
}

// The whole store page: one section per group in GROUPS order, all 5 even when one is
// empty, and in each one article per product of that group, A to Z by name. Right after
// the h1 the Basket (n) link, n the pieces in the basket (0 when not given).
export function renderStorePage(products: readonly Product[], basketPieces: number = 0): string {
  return [
    `<!DOCTYPE html>`,
    `<html lang="en">`,
    `<head>`,
    `<meta charset="utf-8">`,
    `<meta name="viewport" content="width=device-width, initial-scale=1">`,
    `<title>Kettlebird</title>`,
    `<style>${STYLE}</style>`,
    `</head>`,
    `<body>`,
    `<h1>Kettlebird</h1>`,
    `<a href="/basket" data-basket-link>Basket (${basketPieces})</a>`,
    ...GROUPS.map((group) => renderGroup(group, products)),
    `</body>`,
    `</html>`,
    ``,
  ].join("\n");
}
