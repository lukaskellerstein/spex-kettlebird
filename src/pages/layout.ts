import { html, toHtmlString, type SafeHtml } from '../html.ts';

/** The header link to the basket, with the number of items in it. */
export function renderBasketLink(itemCount: number): SafeHtml {
  return html`<nav class="header-nav" aria-label="Basket"><a class="basket-link" href="/basket">Basket (${itemCount})</a></nav>`;
}

/** The frame of every page. Everything it loads comes from the store itself. */
export function renderPage(title: string, body: SafeHtml): string {
  return toHtmlString(html`<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${title}</title>
<link rel="stylesheet" href="/static/styles.css">
</head>
<body>
${body}
<footer class="site-footer"><div class="wrap">Kettlebird — a small family tea business in Czechia.</div></footer>
</body>
</html>
`);
}
