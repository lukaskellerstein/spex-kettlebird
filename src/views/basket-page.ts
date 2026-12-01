import { html } from 'hono/html';
import { lineLimit } from '../basket.ts';
import type { BasketLine, PricedBasket } from '../basket.ts';
import { formatPrice } from '../money.ts';
import { priceLine } from './catalog-page.ts';
import { layout, TAGLINE } from './layout.ts';
import type { Html } from './layout.ts';

const NBSP = ' ';

function slugForm(action: string, slug: string, inner: Html): Html {
  return html`<form method="post" action="${action}">
            <input type="hidden" name="slug" value="${slug}">${inner}
          </form>`;
}

// An item in stock gets an amount field and its line total. A sold-out
// item gets only the label; it can be removed, not changed.
function amountPart(line: BasketLine): Html {
  const { product } = line;
  if (!line.inStock) return html`<span class="line-stock">Není skladem</span>`;
  const fieldId = `amount-${product.slug}`;
  const field = html`
            <label class="visually-hidden" for="${fieldId}">Množství</label>
            <input id="${fieldId}" type="number" name="amount" min="0" max="${lineLimit(product)}" value="${line.amount}">
            <button type="submit">Změnit</button>`;
  return html`${slugForm('/kosik/zmenit', product.slug, field)}
          <span class="line-total">${formatPrice(line.lineTotalHalere)}</span>`;
}

function basketLine(line: BasketLine): Html {
  const { product } = line;
  const note =
    line.amount === product.stock ? html`
          <p class="line-note">Máme jen ${product.stock}${NBSP}ks.</p>` : '';
  return html`
        <li class="basket-line" data-slug="${product.slug}">
          <a class="line-name" href="/#${product.slug}">${product.name}</a>
          <span class="line-price">${priceLine(product)}</span>
          ${amountPart(line)}
          ${slugForm('/kosik/odebrat', product.slug, html`
            <button type="submit" class="secondary">Odebrat</button>`)}${note}
        </li>`;
}

export function basketPage(basket: PricedBasket): Html {
  const header = html`
      <p class="brand"><a href="/">Kettlebird</a></p>
      <p class="tagline">${TAGLINE}</p>`;
  const content =
    basket.lines.length === 0
      ? html`
      <p class="empty">Košík je prázdný.</p>`
      : html`
      <ul class="basket-lines">${basket.lines.map((line) => basketLine(line))}
      </ul>
      <p class="basket-total">Celkem bez dopravy: <strong>${formatPrice(basket.totalHalere)}</strong></p>`;
  const main = html`
      <h1>Košík</h1>${content}
      <p><a href="/">Zpět do obchodu</a></p>`;
  return layout({ title: 'Košík — Kettlebird', header, main, basketPieces: basket.pieces });
}
