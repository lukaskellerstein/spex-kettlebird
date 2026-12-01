// The basket page: the whole HTML document, rendered on the server from the basket lines
// (contracts/basket-page.md, GET /basket). No script, no order button, no shipping.

import type { BasketLine } from "./basket.ts";
import { basketTotal } from "./basket.ts";
import { escapeHtml, formatPrice } from "./page.ts";

const STYLE = `
body { font-family: system-ui, sans-serif; margin: 0 auto; max-width: 48rem; padding: 1rem; color: #222; }
h1 { margin: 0 0 1rem; }
article { border: 1px solid #ddd; border-radius: 0.5rem; padding: 0.75rem; margin-bottom: 1rem; }
article h3 { margin: 0 0 0.25rem; }
article p { margin: 0.25rem 0; }
`;

function renderLine(line: BasketLine): string {
  const name = escapeHtml(line.product.name);
  const id = escapeHtml(String(line.product.id));
  return [
    `<article data-line="${name}">`,
    `<h3>${name}</h3>`,
    `<p data-price>${escapeHtml(formatPrice(line.product.priceCzk))}</p>`,
    `<form method="post" action="/basket/set">`,
    `<input type="hidden" name="id" value="${id}">`,
    `<input type="number" name="amount" value="${line.amount}" min="0" max="${escapeHtml(String(line.product.stock))}">`,
    `<button>Change</button>`,
    `</form>`,
    `<p data-sum>${escapeHtml(formatPrice(line.sumCzk))}</p>`,
    ...(line.stockNote !== "" ? [`<p data-stock-note>${escapeHtml(line.stockNote)}</p>`] : []),
    `<form method="post" action="/basket/remove">`,
    `<input type="hidden" name="id" value="${id}">`,
    `<button>Remove</button>`,
    `</form>`,
    `</article>`,
  ].join("\n");
}

// The whole basket page: one article per line in the order given, then the total and the
// link back; with no line, the empty note and the link, and no total.
export function renderBasketPage(lines: readonly BasketLine[]): string {
  const body =
    lines.length === 0
      ? [`<p data-empty>Your basket is empty</p>`, `<a href="/">Back to the store</a>`]
      : [
          ...lines.map(renderLine),
          `<p data-total>${escapeHtml(formatPrice(basketTotal(lines)))}</p>`,
          `<a href="/">Back to the store</a>`,
        ];
  return [
    `<!DOCTYPE html>`,
    `<html lang="en">`,
    `<head>`,
    `<meta charset="utf-8">`,
    `<meta name="viewport" content="width=device-width, initial-scale=1">`,
    `<title>Basket - Kettlebird</title>`,
    `<style>${STYLE}</style>`,
    `</head>`,
    `<body>`,
    `<h1>Basket</h1>`,
    ...body,
    `</body>`,
    `</html>`,
    ``,
  ].join("\n");
}
