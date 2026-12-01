// The page frame of every page (contracts/store-page.md → Page frame, and
// 002 contracts/basket-ui.md → Changes to the 001 page frame).
// HTML is built only with `html` from hono/html, which escapes every value.
// Never use the `raw` helper on product data (tests/unit/html-safety.test.ts).
import { html } from 'hono/html';
import type { HtmlEscapedString } from 'hono/utils/html';
import { itemCount } from '../../messages.ts';

export type Html = HtmlEscapedString | Promise<HtmlEscapedString>;

// The server always writes 0 items. The script puts in the stored count.
export function renderLayout({ title, main }: { title: string; main: Html }): Html {
  return html`<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${title}</title>
<link rel="stylesheet" href="/static/styles.css">
<script type="module" src="/static/basket.js"></script>
</head>
<body>
<header>
<h1>Kettlebird</h1>
<p>Loose-leaf tea, teapots and cups.</p>
<nav aria-label="Basket"><a class="basket-link" href="/basket">Basket <span class="basket-count">${itemCount(0)}</span></a></nav>
</header>
<main>
${main}
</main>
</body>
</html>
`;
}
