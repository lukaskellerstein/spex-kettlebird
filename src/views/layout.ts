import { SHOP } from '../config.ts';
import { html, type SafeHtml } from './html.ts';

export type LayoutOptions = {
  /** How many things are in the visitor's basket. Leave it out on pages that do not read the basket. */
  basketCount?: number;
  /** True on the basket page itself. */
  onBasketPage?: boolean;
};

/** The frame of every page: head, store name, basket link, and the main content. */
export function layout(title: string, main: SafeHtml, options: LayoutOptions = {}): string {
  const fullTitle = title === SHOP.name ? title : `${title} · ${SHOP.name}`;
  return (
    '<!doctype html>\n' +
    html`<html lang="en">
  <head>
    <meta charset="utf-8">
    <meta name="viewport" content="width=device-width, initial-scale=1">
    <title>${fullTitle}</title>
    <meta name="description" content="${SHOP.name}: ${SHOP.tagline.toLowerCase()}.">
    <link rel="icon" href="/favicon.svg" type="image/svg+xml">
    <link rel="stylesheet" href="/styles.css">
  </head>
  <body>
    <header class="site-header">
      <div>
        <a class="brand" href="/">${SHOP.name}</a>
        <p class="tagline">${SHOP.tagline}</p>
      </div>
      ${basketLink(options)}
    </header>
    <main>
${main}
    </main>
    <footer class="site-footer">
      <p>${SHOP.name} is a small family business.</p>
    </footer>
  </body>
</html>
`.__html
  );
}

function basketLink({ basketCount = 0, onBasketPage = false }: LayoutOptions): SafeHtml {
  return html`<a class="basket-link" href="/basket"${onBasketPage ? html` aria-current="page"` : null}>Basket${
    basketCount > 0
      ? html` <span class="basket-count">${basketCount}</span><span class="visually-hidden"> ${
          basketCount === 1 ? 'item' : 'items'
        }</span>`
      : null
  }</a>`;
}

/** A page with a heading, one line of text, and a link back to the store. */
function messagePage(title: string, text: string): string {
  return layout(
    title,
    html`<section class="message">
      <h1>${title}</h1>
      <p>${text} <a href="/">Back to the store</a></p>
    </section>`,
  );
}

export function notFoundPage(): string {
  return layout(
    'Page not found',
    html`<section class="message">
      <h1>We cannot find this page</h1>
      <p><a href="/">See all our teas</a></p>
    </section>`,
  );
}

export function errorPage(): string {
  return messagePage('Something went wrong', 'Please try again in a moment.');
}

/** For a request that the store refuses: a broken form, or a form from another site. */
export function refusedPage(): string {
  return messagePage('We could not do that', 'Please go back to the store and try again.');
}
