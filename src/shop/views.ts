import {
  CATEGORIES,
  categoryGroup,
  categoryLabel,
  inStock,
  lowestPrice,
  sellableVariants,
  type ProductWithVariants,
} from '../catalog.ts';
import { formatCzk, formatDateTime, itemLabel, sizeLabel } from '../format.ts';
import { html, paragraphs, type SafeHtml } from '../http/html.ts';
import type { Order, OrderItem } from '../orders.ts';
import { formatShipping, shippingFor, type ShippingRule } from '../shipping.ts';
import { errorList, notice, shopLayout, type ShopChrome } from '../views/layout.ts';
import { MAX_QUANTITY, type BasketView } from './basket.ts';

function photo(product: { name: string; photoId: number | null }, className: string): SafeHtml {
  return product.photoId
    ? html`<img class="${className}" src="/foto/${product.photoId}" alt="${product.name}" loading="lazy">`
    : html`<img class="${className} placeholder" src="/static/placeholder.svg" alt="">`;
}

export function stockLabel(stock: number): string {
  if (stock <= 0) return 'Vyprodáno';
  if (stock <= 5) return `Skladem ${stock} ks`;
  return 'Skladem';
}

function shortText(text: string, max = 140): string {
  const flat = text.replace(/\s+/g, ' ').trim();
  return flat.length <= max ? flat : `${flat.slice(0, max).replace(/\s+\S*$/, '')}…`;
}

function card(p: ProductWithVariants): SafeHtml {
  const price = lowestPrice(p);
  const available = inStock(p);
  const isTea = categoryGroup(p.category) === 'tea';
  return html`
    <a class="card" href="/zbozi/${p.id}">
      ${photo(p, 'card-photo')}
      <div class="card-body">
        <h3>${p.name}</h3>
        <p class="muted">${shortText(p.description)}</p>
        <p class="card-foot">
          <span class="price">${price === null ? '' : isTea && sellableVariants(p).length > 1 ? `od ${formatCzk(price)}` : formatCzk(price)}</span>
          <span class="stock ${available ? 'in' : 'out'}">${available ? 'Skladem' : 'Vyprodáno'}</span>
        </p>
      </div>
    </a>`;
}

export function homePage(products: ProductWithVariants[], chrome: ShopChrome): SafeHtml {
  const sections = CATEGORIES.map((c) => ({ ...c, products: products.filter((p) => p.category === c.key) })).filter(
    (c) => c.products.length > 0,
  );
  const body = html`
    <section class="hero">
      <h1>Sypaný čaj od rodiny, která ho pije</h1>
      <p>Zelené, černé, oolongy a bylinky. K tomu pár konvic a šálků. Balíme ručně a posíláme po celé České republice.</p>
    </section>
    ${
      sections.length === 0
        ? html`<p class="empty">Zboží právě doplňujeme. Zastavte se prosím brzy.</p>`
        : sections.map(
            (s) => html`
        <section class="category" id="${s.key}">
          <h2>${s.label}</h2>
          <div class="grid">${s.products.map(card)}</div>
        </section>`,
          )
    }`;
  return shopLayout('Sypané čaje, konvice a šálky', { ...chrome, categories: sections.map((s) => s.key) }, body);
}

export function productPage(p: ProductWithVariants, chrome: ShopChrome): SafeHtml {
  const variants = sellableVariants(p);
  const firstInStock = variants.find((v) => v.stock > 0);
  const isTea = categoryGroup(p.category) === 'tea';

  let buy: SafeHtml;
  if (variants.length === 0) {
    buy = html`<p class="stock out">Momentálně nedostupné.</p>`;
  } else {
    const choice = isTea
      ? html`
        <fieldset class="sizes">
          <legend>Velikost balení</legend>
          ${variants.map(
            (v) => html`
            <label class="size ${v.stock > 0 ? '' : 'disabled'}">
              <input type="radio" name="variant" value="${v.id}" ${v === firstInStock ? html`checked` : ''} ${v.stock > 0 ? '' : html`disabled`} required>
              <span class="size-name">${sizeLabel(v.sizeGrams)}</span>
              <span class="price">${formatCzk(v.price)}</span>
              <span class="stock ${v.stock > 0 ? 'in' : 'out'}">${stockLabel(v.stock)}</span>
            </label>`,
          )}
        </fieldset>`
      : html`
        <input type="hidden" name="variant" value="${variants[0]!.id}">
        <p class="big-price">${formatCzk(variants[0]!.price)}
          <span class="stock ${variants[0]!.stock > 0 ? 'in' : 'out'}">${stockLabel(variants[0]!.stock)}</span></p>`;
    buy = firstInStock
      ? html`
        <form method="post" action="/kosik/pridat" class="buy">
          ${choice}
          <label class="qty">Počet kusů
            <input type="number" name="quantity" value="1" min="1" max="${MAX_QUANTITY}" required>
          </label>
          <button class="button">Do košíku</button>
        </form>`
      : html`<div class="buy">${choice}<p class="stock out">Vyprodáno. Brzy naskladníme.</p></div>`;
  }

  const body = html`
    <nav class="crumbs"><a href="/">Obchod</a> › <a href="/#${p.category}">${categoryLabel(p.category)}</a></nav>
    <article class="product">
      ${photo(p, 'product-photo')}
      <div class="product-info">
        <h1>${p.name}</h1>
        <div class="description">${paragraphs(p.description)}</div>
        ${buy}
      </div>
    </article>`;
  return shopLayout(p.name, chrome, body);
}

function totals(itemsTotal: number, shipping: number): SafeHtml {
  return html`
    <dl class="totals">
      <dt>Zboží</dt><dd>${formatCzk(itemsTotal)}</dd>
      <dt>Doprava (Česká republika)</dt><dd>${formatShipping(shipping)}</dd>
      <dt class="grand">Celkem k úhradě</dt><dd class="grand">${formatCzk(itemsTotal + shipping)}</dd>
    </dl>`;
}

/** Shown while an earlier order from this browser waits for payment. */
function unpaidNotice(order: Order | null): SafeHtml {
  if (!order) return html``;
  return notice(
    'info',
    html`<p><strong>Objednávka ${order.number} čeká na zaplacení.</strong>
      <a href="${order.paymentUrl ?? `/objednavka/${order.publicToken}`}">Zaplatit ji</a></p>
      <p>Když objednáte znovu, tuto objednávku zrušíme.</p>`,
  );
}

/** "Nakupte ještě za více než 120 Kč a dopravu máte zdarma." Empty once shipping is free. */
function freeShippingHint(itemsTotal: number, rule: ShippingRule): SafeHtml {
  if (shippingFor(itemsTotal, rule) === 0) return html``;
  const gap = rule.freeAbove - itemsTotal;
  return html`<p class="muted">${gap === 0 ? 'Přidejte ještě cokoli' : `Nakupte ještě za více než ${formatCzk(gap)}`} a dopravu máte zdarma.</p>`;
}

export function basketPage(
  view: BasketView,
  rule: ShippingRule,
  chrome: ShopChrome,
  message: string | null,
  unpaid: Order | null,
): SafeHtml {
  const shipping = shippingFor(view.itemsTotal, rule);
  if (view.lines.length === 0) {
    return shopLayout(
      'Košík',
      chrome,
      html`
        <h1>Košík</h1>
        ${notice('info', message)}
        <p class="empty">Košík je prázdný.</p>
        <p><a class="button" href="/">Vybrat čaj</a></p>`,
    );
  }
  const body = html`
    <h1>Košík</h1>
    ${notice('ok', message)}
    ${unpaidNotice(unpaid)}
    <table class="basket">
      <thead><tr><th>Zboží</th><th class="num">Cena za kus</th><th>Počet</th><th class="num">Celkem</th><th></th></tr></thead>
      <tbody>
        ${view.lines.map(
          (l) => html`
          <tr class="${l.problem ? 'has-problem' : ''}">
            <td>
              <a href="/zbozi/${l.variant.product.id}">${itemLabel(l.variant.product.name, l.variant.sizeGrams)}</a>
              ${l.problem ? html`<div class="problem">${l.problem}</div>` : ''}
            </td>
            <td class="num">${formatCzk(l.variant.price)}</td>
            <td>
              <form method="post" action="/kosik/upravit" class="inline">
                <input type="hidden" name="variant" value="${l.variant.id}">
                <input type="number" name="quantity" value="${l.quantity}" min="0" max="${MAX_QUANTITY}" aria-label="Počet kusů">
                <button class="button small secondary">Změnit</button>
              </form>
            </td>
            <td class="num">${formatCzk(l.lineTotal)}</td>
            <td>
              <form method="post" action="/kosik/upravit" class="inline">
                <input type="hidden" name="variant" value="${l.variant.id}">
                <input type="hidden" name="quantity" value="0">
                <button class="link-button">Odebrat</button>
              </form>
            </td>
          </tr>`,
        )}
      </tbody>
    </table>
    ${totals(view.itemsTotal, shipping)}
    ${freeShippingHint(view.itemsTotal, rule)}
    ${
      view.hasProblems
        ? html`<div class="notice notice-error">Některé zboží teď nemáme v potřebném množství. Upravte prosím košík.</div>`
        : html`<p class="actions"><a class="button" href="/pokladna">Pokračovat k pokladně</a></p>`
    }`;
  return shopLayout('Košík', chrome, body);
}

export type CheckoutValues = {
  name: string;
  email: string;
  street: string;
  city: string;
  postalCode: string;
  /** The customer ticked "I agree with the terms". */
  terms?: boolean;
};

export function checkoutPage(
  view: BasketView,
  rule: ShippingRule,
  values: CheckoutValues,
  errors: string[],
  chrome: ShopChrome,
  checkoutId: string,
  unpaid: Order | null,
): SafeHtml {
  const shipping = shippingFor(view.itemsTotal, rule);
  const body = html`
    <h1>Pokladna</h1>
    ${errorList(errors)}
    ${unpaidNotice(unpaid)}
    <div class="checkout">
      <form method="post" action="/pokladna" class="form">
        <input type="hidden" name="checkout_id" value="${checkoutId}">
        <input type="hidden" name="expected_total" value="${view.itemsTotal + shipping}">
        <h2>Doručovací údaje</h2>
        <label>Jméno a příjmení
          <input name="name" value="${values.name}" autocomplete="name" required maxlength="100">
        </label>
        <label>E-mail <small class="muted">— pošleme na něj potvrzení objednávky</small>
          <input name="email" type="email" value="${values.email}" autocomplete="email" required maxlength="254">
        </label>
        <label>Ulice a číslo domu
          <input name="street" value="${values.street}" autocomplete="street-address" required maxlength="120">
        </label>
        <div class="row">
          <label class="grow">Obec
            <input name="city" value="${values.city}" autocomplete="address-level2" required maxlength="80">
          </label>
          <label>PSČ
            <input name="postal_code" value="${values.postalCode}" autocomplete="postal-code" inputmode="numeric" required maxlength="6" size="6">
          </label>
        </div>
        <p class="muted">Země: Česká republika. Jinam zatím neposíláme.</p>
        <label class="check">
          <input type="checkbox" name="terms" value="1" required ${values.terms ? 'checked' : ''}>
          Přečetl(a) jsem si <a href="/obchodni-podminky" target="_blank" rel="noopener">obchodní podmínky</a> včetně poučení o odstoupení od smlouvy a souhlasím s nimi.
        </label>
        <p class="muted">S Vašimi údaji zacházíme podle <a href="/ochrana-osobnich-udaju" target="_blank" rel="noopener">zásad ochrany osobních údajů</a>.</p>
        <p class="big-price">K zaplacení ${formatCzk(view.itemsTotal + shipping)}</p>
        <button class="button big">Objednat s povinností platby</button>
        <p class="muted">Potom Vás přesměrujeme na platební bránu. Účet si zakládat nemusíte.</p>
      </form>
      <aside class="summary">
        <h2>Shrnutí</h2>
        <ul class="summary-lines">
          ${view.lines.map(
            (l) => html`<li><span>${l.quantity}× ${itemLabel(l.variant.product.name, l.variant.sizeGrams)}</span><span>${formatCzk(l.lineTotal)}</span></li>`,
          )}
        </ul>
        ${totals(view.itemsTotal, shipping)}
        <p><a href="/kosik">Upravit košík</a></p>
      </aside>
    </div>`;
  return shopLayout('Pokladna', chrome, body);
}

export function orderPage(order: Order, items: OrderItem[], chrome: ShopChrome): SafeHtml {
  let status: SafeHtml;
  switch (order.status) {
    case 'pending_payment':
      status = html`
        <div class="notice notice-info">
          <p><strong>Čekáme na potvrzení platby.</strong> Jakmile platba dorazí, pošleme potvrzení na ${order.customer.email}.</p>
          <p><a href="/objednavka/${order.publicToken}">Obnovit stav</a>
          ${order.paymentUrl ? html` · <a href="${order.paymentUrl}">Zpět na platební bránu</a>` : ''}</p>
        </div>`;
      break;
    case 'paid':
      status = html`
        <div class="notice notice-ok">
          <p><strong>Děkujeme, objednávka je zaplacená.</strong></p>
          <p>Potvrzení jsme poslali na ${order.customer.email}. Zboží brzy zabalíme a odešleme.</p>
        </div>`;
      break;
    case 'shipped':
      status = html`
        <div class="notice notice-ok">
          <p><strong>Objednávka je odeslaná</strong> (${formatDateTime(order.shippedAt!)}).</p>
        </div>`;
      break;
    case 'cancelled':
      status = html`
        <div class="notice notice-error">
          <p><strong>Objednávka je zrušená.</strong> ${order.cancelReason ?? ''} Peníze jsme nepřijali.</p>
          ${chrome.basketCount ? html`<p>Košík Vám zůstal uložený. <a href="/kosik">Zkusit to znovu</a></p>` : ''}
        </div>`;
      break;
  }

  const c = order.customer;
  const body = html`
    <h1>Objednávka ${order.number}</h1>
    ${status}
    <div class="checkout">
      <section>
        <h2>Zboží</h2>
        <ul class="summary-lines">
          ${items.map(
            (i) => html`<li><span>${i.quantity}× ${itemLabel(i.productName, i.sizeGrams)}</span><span>${formatCzk(i.unitPrice * i.quantity)}</span></li>`,
          )}
        </ul>
        ${totals(order.itemsTotal, order.shipping)}
      </section>
      <aside class="summary">
        <h2>Doručovací adresa</h2>
        <address>${c.name}<br>${c.street}<br>${c.postalCode} ${c.city}<br>Česká republika</address>
        <p class="muted">Objednáno ${formatDateTime(order.createdAt)}</p>
      </aside>
    </div>
    ${
      order.status === 'paid' || order.status === 'shipped'
        ? html`<p class="muted">Od smlouvy můžete odstoupit bez udání důvodu do 14 dnů od převzetí zboží.
            <a href="/odstoupeni?t=${order.publicToken}">Odstoupit od smlouvy zde</a></p>`
        : ''
    }
    <p><a href="/">Zpět do obchodu</a></p>`;
  return shopLayout(`Objednávka ${order.number}`, chrome, body);
}
