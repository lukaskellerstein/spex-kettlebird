import {
  CATEGORIES,
  categoryGroup,
  categoryLabel,
  type Category,
  type ProductWithVariants,
} from '../catalog.ts';
import { formatCzk, formatDateTime, itemLabel, sizeLabel } from '../format.ts';
import { html, type SafeHtml } from '../http/html.ts';
import { ORDER_STATUSES, STATUS_LABELS, type Order, type OrderItem, type OrderStatus } from '../orders.ts';
import type { SellerForm } from '../seller.ts';
import { formatShipping } from '../shipping.ts';
import { adminLayout, errorList, notice, type AdminChrome } from '../views/layout.ts';
import type { Withdrawal } from '../withdrawals.ts';
import { MIN_PASSWORD_LENGTH } from './auth.ts';

const csrfField = (chrome: AdminChrome) => html`<input type="hidden" name="_csrf" value="${chrome.csrf}">`;

// ---------------------------------------------------------------------------
// First setup and sign-in

export type SetupValues = { name1: string; email1: string; name2: string; email2: string };

export function setupPage(values: SetupValues, errors: string[], chrome: AdminChrome): SafeHtml {
  const owner = (n: 1 | 2) => html`
    <fieldset>
      <legend>${n}. majitel</legend>
      <label>Jméno <input name="name${n}" value="${n === 1 ? values.name1 : values.name2}" required maxlength="80" autocomplete="off"></label>
      <label>E-mail (slouží k přihlášení) <input name="email${n}" type="email" value="${n === 1 ? values.email1 : values.email2}" required maxlength="254" autocomplete="off"></label>
      <label>Heslo <input name="password${n}" type="password" required minlength="${MIN_PASSWORD_LENGTH}" autocomplete="new-password"></label>
      <label>Heslo ještě jednou <input name="password${n}b" type="password" required minlength="${MIN_PASSWORD_LENGTH}" autocomplete="new-password"></label>
    </fieldset>`;
  return adminLayout(
    'První nastavení',
    chrome,
    html`
      <div class="narrow">
        <h1>První nastavení</h1>
        <p>Založte dva účty pro správu obchodu. Každý z vás si zvolí vlastní heslo, aspoň ${MIN_PASSWORD_LENGTH} znaků.</p>
        ${errorList(errors)}
        <form method="post" action="/admin/setup" class="form">
          <label>Kód pro první nastavení <small class="muted">— vypsal ho program v terminálu při spuštění</small>
            <input name="code" required autocomplete="off" placeholder="ABCD-EFGH">
          </label>
          ${owner(1)}
          ${owner(2)}
          <button class="button">Založit účty</button>
        </form>
      </div>`,
  );
}

export function loginPage(email: string, next: string, message: SafeHtml | null, error: string | null, chrome: AdminChrome): SafeHtml {
  return adminLayout(
    'Přihlášení',
    chrome,
    html`
      <div class="narrow">
        <h1>Přihlášení do správy</h1>
        ${notice('ok', message)}
        ${error ? errorList([error]) : ''}
        <form method="post" action="/admin/login" class="form">
          <input type="hidden" name="next" value="${next}">
          <label>E-mail <input name="email" type="email" value="${email}" required autocomplete="username"></label>
          <label>Heslo <input name="password" type="password" required autocomplete="current-password"></label>
          <button class="button">Přihlásit</button>
        </form>
      </div>`,
  );
}

// ---------------------------------------------------------------------------
// Orders

function statusBadge(status: OrderStatus): SafeHtml {
  return html`<span class="badge status-${status}">${STATUS_LABELS[status]}</span>`;
}

export function ordersPage(
  orders: Order[],
  counts: Record<OrderStatus, number>,
  current: OrderStatus | null,
  withdrawals: Withdrawal[],
  chrome: AdminChrome,
): SafeHtml {
  const tab = (status: OrderStatus | null, label: string, count: number | null) =>
    html`<a href="/admin/orders${status ? `?stav=${status}` : '?stav=vse'}" class="${current === status ? 'active' : ''}">${label}${
      count !== null ? html` <span class="pill">${count}</span>` : ''
    }</a>`;
  return adminLayout(
    'Objednávky',
    { ...chrome, active: 'orders' },
    html`
      <h1>Objednávky</h1>
      ${
        withdrawals.length
          ? html`<div class="notice notice-error" role="status">
              <p><strong>Odstoupení od smlouvy k vyřízení: ${withdrawals.length}</strong></p>
              <ul>${withdrawals.map(
                (w) => html`<li><a href="/admin/orders/${w.orderId}">${w.orderNumber}</a> — ${w.name}, ${formatDateTime(w.createdAt)}</li>`,
              )}</ul>
            </div>`
          : ''
      }
      <nav class="tabs">
        ${ORDER_STATUSES.map((s) => tab(s, STATUS_LABELS[s], counts[s]))}
        ${tab(null, 'Všechny', null)}
      </nav>
      ${
        orders.length === 0
          ? html`<p class="empty">${current === 'paid' ? 'Nic k odeslání. Všechno je venku.' : 'Žádné objednávky.'}</p>`
          : html`
        <table class="list">
          <thead><tr><th>Číslo</th><th>Vytvořeno</th><th>Zákazník</th><th>Obec</th><th class="num">Celkem</th><th>Stav</th></tr></thead>
          <tbody>
            ${orders.map(
              (o) => html`
              <tr>
                <td><a href="/admin/orders/${o.id}">${o.number}</a>${o.attention ? html` <span class="badge warn" title="${o.attention}">!</span>` : ''}</td>
                <td>${formatDateTime(o.createdAt)}</td>
                <td>${o.customer.name}</td>
                <td>${o.customer.city}</td>
                <td class="num">${formatCzk(o.total)}</td>
                <td>${statusBadge(o.status)}</td>
              </tr>`,
            )}
          </tbody>
        </table>`
      }`,
  );
}

function withdrawalsSection(withdrawals: Withdrawal[], chrome: AdminChrome): SafeHtml {
  if (withdrawals.length === 0) return html``;
  return html`
    <section class="withdrawals">
      <h2>Odstoupení od smlouvy</h2>
      ${withdrawals.map(
        (w) => html`
        <div class="notice ${w.handledAt ? 'notice-ok' : 'notice-error'}">
          <p><strong>Přijato ${formatDateTime(w.createdAt)}</strong> od ${w.name} (${w.email}).
            Vrací: ${w.itemsNote || 'celou objednávku'}.</p>
          ${
            w.handledAt
              ? html`<p>Vyřízeno ${formatDateTime(w.handledAt)}${w.handledBy ? ` (${w.handledBy})` : ''}.</p>`
              : html`
            <p>Zákazník pošle zboží zpět. Peníze vraťte do 14 dnů od odstoupení, ale až po vrácení zboží
              (nebo dokladu o odeslání). Vrací se i doprava. Platební brána zde peníze sama nevrací.</p>
            <form method="post" action="/admin/withdrawals/${w.id}/handled">
              ${csrfField(chrome)}
              <button class="button small">Peníze jsou vrácené — vyřízeno</button>
            </form>`
          }
        </div>`,
      )}
    </section>`;
}

export function orderDetailPage(
  order: Order,
  items: OrderItem[],
  withdrawals: Withdrawal[],
  message: string | null,
  chrome: AdminChrome,
): SafeHtml {
  const c = order.customer;
  return adminLayout(
    `Objednávka ${order.number}`,
    { ...chrome, active: 'orders' },
    html`
      <p class="crumbs"><a href="/admin/orders">← Objednávky</a></p>
      <h1>Objednávka ${order.number} ${statusBadge(order.status)}</h1>
      ${notice('ok', message)}
      ${order.attention ? html`<div class="notice notice-error"><strong>Pozor:</strong> ${order.attention}</div>` : ''}
      ${withdrawalsSection(withdrawals, chrome)}
      ${
        order.status === 'paid'
          ? html`
        <form method="post" action="/admin/orders/${order.id}/ship" class="ship-form">
          ${csrfField(chrome)}
          <button class="button">Označit jako odeslané</button>
          <span class="muted">Zákazník dostane e-mail, že zásilka je na cestě.</span>
        </form>`
          : ''
      }
      <div class="columns">
        <section>
          <h2>Zboží</h2>
          <table class="list">
            <thead><tr><th>Zboží</th><th class="num">Kusů</th><th class="num">Cena za kus</th><th class="num">Celkem</th></tr></thead>
            <tbody>
              ${items.map(
                (i) => html`
                <tr><td>${itemLabel(i.productName, i.sizeGrams)}</td><td class="num">${i.quantity}</td>
                <td class="num">${formatCzk(i.unitPrice)}</td><td class="num">${formatCzk(i.unitPrice * i.quantity)}</td></tr>`,
              )}
              <tr><td colspan="3">Doprava</td><td class="num">${formatShipping(order.shipping)}</td></tr>
              <tr class="grand"><td colspan="3">Celkem</td><td class="num">${formatCzk(order.total)}</td></tr>
            </tbody>
          </table>
        </section>
        <section>
          <h2>Doručit na</h2>
          <address class="ship-to">${c.name}<br>${c.street}<br>${c.postalCode} ${c.city}<br>Česká republika</address>
          <p><a href="mailto:${c.email}">${c.email}</a></p>
          <h2>Průběh</h2>
          <dl class="facts">
            <dt>Vytvořeno</dt><dd>${formatDateTime(order.createdAt)}</dd>
            ${order.paidAt ? html`<dt>Zaplaceno</dt><dd>${formatDateTime(order.paidAt)}</dd>` : ''}
            ${order.shippedAt ? html`<dt>Odesláno</dt><dd>${formatDateTime(order.shippedAt)}${order.shippedBy ? ` (${order.shippedBy})` : ''}</dd>` : ''}
            ${order.cancelledAt ? html`<dt>Zrušeno</dt><dd>${formatDateTime(order.cancelledAt)} — ${order.cancelReason ?? ''}</dd>` : ''}
            ${order.termsVersion ? html`<dt>Obchodní podmínky</dt><dd>verze ${order.termsVersion}</dd>` : ''}
            <dt>Platba</dt><dd>${order.paymentProvider}${order.paymentProvider === 'fake' ? ' (testovací)' : ''} · <code>${order.paymentId ?? '—'}</code></dd>
          </dl>
        </section>
      </div>`,
  );
}

// ---------------------------------------------------------------------------
// Products

function variantSummary(p: ProductWithVariants): SafeHtml {
  return html`${p.variants.map(
    (v) =>
      html`<div class="${v.active ? '' : 'muted strike'}">${v.sizeGrams ? html`<strong>${sizeLabel(v.sizeGrams)}</strong> ` : ''}${formatCzk(v.price)} · ${v.stock} ks</div>`,
  )}`;
}

export function productsPage(products: ProductWithVariants[], message: string | null, chrome: AdminChrome): SafeHtml {
  return adminLayout(
    'Zboží',
    { ...chrome, active: 'products' },
    html`
      <div class="title-row">
        <h1>Zboží</h1>
        <a class="button" href="/admin/products/new">Přidat zboží</a>
      </div>
      ${notice('ok', message)}
      ${
        products.length === 0
          ? html`<p class="empty">Zatím tu nic není. Začněte tlačítkem „Přidat zboží“.</p>`
          : CATEGORIES.map((c) => {
              const inCategory = products.filter((p) => p.category === c.key);
              if (inCategory.length === 0) return '';
              return html`
          <h2>${c.label}</h2>
          <table class="list products">
            <thead><tr><th></th><th>Název</th><th>Cena a sklad</th><th>V obchodě</th></tr></thead>
            <tbody>
              ${inCategory.map(
                (p) => html`
                <tr class="${p.visible ? '' : 'hidden-row'}">
                  <td>${p.photoId ? html`<img class="thumb" src="/foto/${p.photoId}" alt="">` : html`<img class="thumb placeholder" src="/static/placeholder.svg" alt="">`}</td>
                  <td><a href="/admin/products/${p.id}">${p.name}</a></td>
                  <td>${variantSummary(p)}</td>
                  <td>${p.visible ? 'Ano' : html`<span class="badge">Skryto</span>`}</td>
                </tr>`,
              )}
            </tbody>
          </table>`;
            })
      }`,
  );
}

export function chooseCategoryPage(chrome: AdminChrome): SafeHtml {
  return adminLayout(
    'Přidat zboží',
    { ...chrome, active: 'products' },
    html`
      <p class="crumbs"><a href="/admin/products">← Zboží</a></p>
      <h1>Přidat zboží</h1>
      <p>Co přidáváte? Čaj prodáváme ve velikostech 50 g, 100 g a 250 g. Konvice a šálky velikost nemají.</p>
      <div class="choices">
        ${CATEGORIES.map((c) => html`<a class="button secondary" href="/admin/products/new?category=${c.key}">${c.label}</a>`)}
      </div>`,
  );
}

export type VariantDraft = {
  sizeGrams: number | null;
  active: boolean;
  price: string;
  stock: string;
  stockShown: string;
};

export type ProductDraft = {
  category: Category;
  name: string;
  description: string;
  visible: boolean;
  variants: VariantDraft[];
};

export function slotKey(sizeGrams: number | null): string {
  return sizeGrams === null ? 'single' : String(sizeGrams);
}

export function productFormPage(
  draft: ProductDraft,
  productId: number | null,
  photoId: number | null,
  errors: string[],
  chrome: AdminChrome,
): SafeHtml {
  const isTea = categoryGroup(draft.category) === 'tea';
  const sameGroup = CATEGORIES.filter((c) => c.group === categoryGroup(draft.category));
  const action = productId ? `/admin/products/${productId}` : `/admin/products/new?category=${draft.category}`;
  const title = productId ? draft.name || 'Upravit zboží' : `Nové zboží: ${categoryLabel(draft.category)}`;

  const variantRows = draft.variants.map((v) => {
    const k = slotKey(v.sizeGrams);
    return html`
      <tr>
        ${isTea ? html`<td><strong>${sizeLabel(v.sizeGrams)}</strong></td>` : ''}
        ${isTea ? html`<td><input type="checkbox" name="active_${k}" value="1" ${v.active ? html`checked` : ''} aria-label="Prodávat ${sizeLabel(v.sizeGrams)}"></td>` : ''}
        <td><input name="price_${k}" value="${v.price}" inputmode="decimal" size="8" aria-label="Cena ${sizeLabel(v.sizeGrams)}"> Kč</td>
        <td>
          <input name="stock_${k}" value="${v.stock}" type="number" min="0" max="100000" step="1" aria-label="Skladem ${sizeLabel(v.sizeGrams)}"> ks
          <input type="hidden" name="stock_shown_${k}" value="${v.stockShown}">
        </td>
      </tr>`;
  });

  return adminLayout(
    title,
    { ...chrome, active: 'products' },
    html`
      <p class="crumbs"><a href="/admin/products">← Zboží</a></p>
      <h1>${title}</h1>
      ${errorList(errors)}
      <form method="post" action="${action}" enctype="multipart/form-data" class="form product-form">
        ${csrfField(chrome)}
        <label>Druh
          <select name="category">
            ${sameGroup.map((c) => html`<option value="${c.key}" ${c.key === draft.category ? html`selected` : ''}>${c.label}</option>`)}
          </select>
        </label>
        <label>Název <input name="name" value="${draft.name}" required maxlength="120"></label>
        <label>Popis <small class="muted">— krátký text pro zákazníky; prázdný řádek začne nový odstavec</small>
          <textarea name="description" rows="6" maxlength="2000">${draft.description}</textarea>
        </label>

        <fieldset>
          <legend>${isTea ? 'Velikosti, ceny a sklad' : 'Cena a sklad'}</legend>
          <table class="variants">
            <thead><tr>${isTea ? html`<th>Velikost</th><th>Prodávat</th>` : ''}<th>Cena</th><th>Skladem</th></tr></thead>
            <tbody>${variantRows}</tbody>
          </table>
          <p class="muted">Cena je konečná cena pro zákazníka.
            „Skladem“ je počet kusů, které ještě můžeme prodat: zaplacené a rozpracované objednávky jsou už odečtené.
            Když číslo změníte, obchod přičte nebo odečte jen rozdíl (třeba +10 po nové dodávce), takže prodeje během úprav se neztratí.
            Při 0 obchod ukáže „Vyprodáno“.</p>
        </fieldset>

        <fieldset>
          <legend>Fotka</legend>
          ${photoId ? html`<img class="photo-preview" src="/foto/${photoId}" alt="">
            <label class="check"><input type="checkbox" name="remove_photo" value="1"> Odebrat fotku</label>` : ''}
          <label>${photoId ? 'Nahrát jinou fotku' : 'Nahrát fotku'} <small class="muted">— JPEG, PNG nebo WebP, nejvýš 5 MB</small>
            <input type="file" name="photo" accept="image/jpeg,image/png,image/webp">
          </label>
        </fieldset>

        <label class="check"><input type="checkbox" name="visible" value="1" ${draft.visible ? html`checked` : ''}> Ukázat v obchodě
          <small class="muted">— bez zaškrtnutí je zboží skryté (třeba když ho už neprodáváme)</small></label>

        <div class="actions">
          <button class="button">Uložit</button>
          ${productId ? html`<a href="/zbozi/${productId}" target="_blank" rel="noopener">Ukázat v obchodě ↗</a>` : ''}
        </div>
      </form>`,
  );
}

// ---------------------------------------------------------------------------
// Account and backup

// ---------------------------------------------------------------------------
// Seller details

export function sellerPage(values: SellerForm, errors: string[], message: string | null, chrome: AdminChrome): SafeHtml {
  return adminLayout(
    'Údaje obchodu',
    { ...chrome, active: 'settings' },
    html`
      <h1>Údaje obchodu</h1>
      ${notice('ok', message)}
      <p>Zákon chce, aby e-shop ukázal, kdo prodává. Tyto údaje jsou v patičce webu, v
        <a href="/obchodni-podminky" target="_blank" rel="noopener">obchodních podmínkách</a>, v
        <a href="/ochrana-osobnich-udaju" target="_blank" rel="noopener">zásadách ochrany osobních údajů</a> a v e-mailech zákazníkům.</p>
      ${errorList(errors)}
      <form method="post" action="/admin/settings" class="form narrow">
        ${csrfField(chrome)}
        <label>Jméno a příjmení podnikatele, nebo název firmy
          <input name="name" value="${values.name}" maxlength="120" placeholder="Jana Nováková">
        </label>
        <label>IČO
          <input name="ico" value="${values.ico}" inputmode="numeric" maxlength="10" size="10">
        </label>
        <label class="check"><input type="checkbox" name="vat_payer" value="1" ${values.vatPayer === '1' ? 'checked' : ''}> Jsme plátci DPH</label>
        <label>DIČ <small class="muted">— jen pro plátce DPH, například CZ12345678</small>
          <input name="dic" value="${values.dic}" maxlength="14" size="14">
        </label>
        <label>Sídlo nebo místo podnikání <small class="muted">— každý řádek adresy na nový řádek</small>
          <textarea name="address" rows="3" maxlength="300">${values.address}</textarea>
        </label>
        <label>Zápis v rejstříku <small class="muted">— nepovinné, například „Zapsán v živnostenském rejstříku.“</small>
          <input name="register" value="${values.register}" maxlength="200">
        </label>
        <label>Telefon <small class="muted">— nepovinné</small>
          <input name="phone" value="${values.phone}" maxlength="40" autocomplete="tel">
        </label>
        <label>Adresa pro vrácení zboží <small class="muted">— jen když je jiná než sídlo</small>
          <textarea name="return_address" rows="3" maxlength="300">${values.returnAddress}</textarea>
        </label>
        <label>Dodací lhůta <small class="muted">— pracovní dny od zaplacení do odeslání</small>
          <input name="delivery_days" type="number" min="1" max="30" value="${values.deliveryDays}" required>
        </label>
        <button class="button">Uložit</button>
      </form>
      <p class="muted">Texty obchodních podmínek a zásad jsou v programu (soubor <code>src/legal.ts</code>).
        Před spuštěním naostro je musí zkontrolovat právník.</p>`,
  );
}

export function accountPage(message: string | null, errors: string[], chrome: AdminChrome): SafeHtml {
  return adminLayout(
    'Účet a záloha',
    { ...chrome, active: 'account' },
    html`
      <h1>Účet a záloha</h1>
      ${notice('ok', message)}
      <div class="columns">
        <section>
          <h2>Změna hesla</h2>
          ${errorList(errors)}
          <form method="post" action="/admin/account/password" class="form">
            ${csrfField(chrome)}
            <label>Současné heslo <input name="current" type="password" required autocomplete="current-password"></label>
            <label>Nové heslo <input name="password" type="password" required minlength="${MIN_PASSWORD_LENGTH}" autocomplete="new-password"></label>
            <label>Nové heslo ještě jednou <input name="password2" type="password" required minlength="${MIN_PASSWORD_LENGTH}" autocomplete="new-password"></label>
            <button class="button">Změnit heslo</button>
          </form>
        </section>
        <section>
          <h2>Záloha</h2>
          <p>Celý obchod — zboží, fotky, objednávky i účty — je v jednom souboru. Stáhněte si jeho kopii a uložte ji mimo tento počítač, třeba jednou týdně.</p>
          <p><a class="button secondary" href="/admin/backup">Stáhnout zálohu</a></p>
          <p class="muted">Obnova: zastavte program, nahraďte soubor <code>data/kettlebird.db</code> zálohou a program znovu spusťte.</p>
        </section>
      </div>`,
  );
}
