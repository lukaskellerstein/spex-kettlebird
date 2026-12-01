import { SHOP } from '../config.ts';
import { html, type SafeHtml } from './html.ts';

/** The frame of every page: head, store name, and the main content. */
export function layout(title: string, main: SafeHtml): string {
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
      <a class="brand" href="/">${SHOP.name}</a>
      <p class="tagline">${SHOP.tagline}</p>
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
  return layout(
    'Something went wrong',
    html`<section class="message">
      <h1>Something went wrong</h1>
      <p>Please try again in a moment. <a href="/">Back to the store</a></p>
    </section>`,
  );
}
