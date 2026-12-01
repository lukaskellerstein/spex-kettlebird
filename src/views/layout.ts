import { html } from 'hono/html';

// Hono's html template escapes every value put into it. Never use raw() on
// text that comes from the data.
export type Html = ReturnType<typeof html>;

export const TAGLINE = 'Sypané čaje, konvice a šálky';

// Every page shows the basket link in its header. It is not inside the
// <nav> of the group links.
export function layout(page: { title: string; header: Html; main: Html; basketPieces: number }): Html {
  return html`<!doctype html>
<html lang="cs">
  <head>
    <meta charset="utf-8">
    <meta name="viewport" content="width=device-width, initial-scale=1">
    <title>${page.title}</title>
    <link rel="stylesheet" href="/styles.css">
  </head>
  <body>
    <header class="site-header">
      <a class="basket-link" href="/kosik">Košík (${page.basketPieces})</a>${page.header}
    </header>
    <main>${page.main}</main>
  </body>
</html>`;
}
