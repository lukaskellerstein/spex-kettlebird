import { html } from 'hono/html';
import { layout, TAGLINE } from './layout.ts';
import type { Html } from './layout.ts';

export function notFoundPage(basketPieces: number): Html {
  return layout({
    basketPieces,
    title: 'Stránka nenalezena — Kettlebird',
    header: html`
      <p class="brand"><a href="/">Kettlebird</a></p>
      <p class="tagline">${TAGLINE}</p>`,
    main: html`
      <h1>Stránka nenalezena</h1>
      <p><a href="/">Zpět do obchodu</a></p>`,
  });
}
