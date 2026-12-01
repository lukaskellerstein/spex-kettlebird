import { formatCzk, formatDateTime } from '../format.ts';
import { html, type SafeHtml } from '../http/html.ts';
import { WITHDRAWAL_DAYS, type LegalDoc } from '../legal.ts';
import type { Order } from '../orders.ts';
import { oneLine, returnAddressOf } from '../seller.ts';
import type { Withdrawal } from '../withdrawals.ts';
import { errorList, shopLayout, type ShopChrome } from '../views/layout.ts';

/** Plain text with web addresses → escaped HTML with links. */
function linkify(text: string): SafeHtml {
  const parts = text.split(/(https?:\/\/[^\s]*[^\s.,;:)“])/);
  return html`${parts.map((part, i) => (i % 2 ? html`<a href="${part}">${part}</a>` : part))}`;
}

export function legalPage(doc: LegalDoc, chrome: ShopChrome): SafeHtml {
  const body = html`
    <article class="legal">
      <h1>${doc.title}</h1>
      <p class="muted">${linkify(doc.intro)}</p>
      ${doc.sections.map(
        (section, i) => html`
        <section>
          <h2>${i + 1}. ${section.title}</h2>
          ${section.blocks.map((block) =>
            typeof block === 'string'
              ? html`<p>${linkify(block)}</p>`
              : html`<ul>${block.map((item) => html`<li>${linkify(item)}</li>`)}</ul>`,
          )}
        </section>`,
      )}
    </article>`;
  return shopLayout(doc.title, chrome, body);
}

export type WithdrawalValues = { orderNumber: string; name: string; email: string; itemsNote: string };

function steps(chrome: ShopChrome): SafeHtml {
  return html`
    <ol>
      <li>Zboží nám pošlete do ${WITHDRAWAL_DAYS} dnů od odstoupení na adresu
        <strong>${oneLine(returnAddressOf(chrome.seller)) || chrome.shopEmail}</strong>. Ne na dobírku. Poštovné za vrácení platíte Vy.</li>
      <li>Peníze vrátíme do ${WITHDRAWAL_DAYS} dnů od odstoupení, včetně dopravy, stejným způsobem, jakým jste platili.
        Nejdříve ale potom, co zboží dostaneme zpět nebo co nám pošlete doklad o odeslání.</li>
    </ol>`;
}

/** Step 1: the customer says which order. */
export function withdrawalFormPage(values: WithdrawalValues, errors: string[], chrome: ShopChrome): SafeHtml {
  const body = html`
    <div class="narrow">
      <h1>Odstoupení od smlouvy</h1>
      <p>Od smlouvy můžete odstoupit bez udání důvodu do ${WITHDRAWAL_DAYS} dnů od převzetí zboží.
        Vyplňte formulář. Přijetí Vám hned potvrdíme e-mailem.
        Podrobnosti jsou v <a href="/obchodni-podminky">obchodních podmínkách</a>.</p>
      ${errorList(errors)}
      <form method="post" action="/odstoupeni" class="form">
        <label>Číslo objednávky <small class="muted">— najdete ho v potvrzovacím e-mailu, například KB-00042</small>
          <input name="order_number" value="${values.orderNumber}" required maxlength="20">
        </label>
        <label>Jméno a příjmení
          <input name="name" value="${values.name}" autocomplete="name" required maxlength="100">
        </label>
        <label>E-mail <small class="muted">— ten, na který přišlo potvrzení objednávky</small>
          <input name="email" type="email" value="${values.email}" autocomplete="email" required maxlength="254">
        </label>
        <label>Vracíte jen část zboží? Napište které. <small class="muted">— nepovinné, prázdné pole znamená celou objednávku</small>
          <textarea name="items_note" rows="3" maxlength="1000">${values.itemsNote}</textarea>
        </label>
        <button class="button">Pokračovat</button>
      </form>
      <h2>Co bude dál</h2>
      ${steps(chrome)}
      <p class="muted">Odstoupit můžete i e-mailem na <a href="mailto:${chrome.shopEmail}">${chrome.shopEmail}</a> nebo dopisem.
        Vzorový formulář je na konci <a href="/obchodni-podminky">obchodních podmínek</a>.</p>
    </div>`;
  return shopLayout('Odstoupení od smlouvy', chrome, body);
}

/** Step 2: the customer checks the facts and confirms. */
export function withdrawalConfirmPage(
  values: WithdrawalValues,
  order: Order,
  formId: string,
  chrome: ShopChrome,
): SafeHtml {
  const hidden = html`
    <input type="hidden" name="order_number" value="${order.number}">
    <input type="hidden" name="name" value="${values.name}">
    <input type="hidden" name="email" value="${values.email}">`;
  const body = html`
    <div class="narrow">
      <h1>Potvrďte odstoupení od smlouvy</h1>
      <dl class="facts">
        <dt>Objednávka</dt><dd>${order.number} z ${formatDateTime(order.createdAt)}, ${formatCzk(order.total)}</dd>
        <dt>Jméno</dt><dd>${values.name}</dd>
        <dt>E-mail</dt><dd>${values.email}</dd>
        <dt>Vracené zboží</dt><dd>${values.itemsNote || 'celá objednávka'}</dd>
      </dl>
      <form method="post" action="/odstoupeni/potvrdit" class="form">
        ${hidden}
        <input type="hidden" name="items_note" value="${values.itemsNote}">
        <input type="hidden" name="form_id" value="${formId}">
        <button class="button big">Potvrdit odstoupení od smlouvy</button>
      </form>
      <form method="get" action="/odstoupeni" class="inline">
        <input type="hidden" name="objednavka" value="${order.number}">
        <input type="hidden" name="jmeno" value="${values.name}">
        <input type="hidden" name="email" value="${values.email}">
        <input type="hidden" name="zbozi" value="${values.itemsNote}">
        <button class="link-button">Zpět a upravit</button>
      </form>
    </div>`;
  return shopLayout('Potvrďte odstoupení od smlouvy', chrome, body);
}

/** Step 3: received. */
export function withdrawalDonePage(w: Withdrawal, chrome: ShopChrome): SafeHtml {
  const body = html`
    <div class="narrow">
      <h1>Odstoupení jsme přijali</h1>
      <div class="notice notice-ok" role="status">
        <p>Odstoupení od smlouvy u objednávky <strong>${w.orderNumber}</strong> jsme přijali ${formatDateTime(w.createdAt)}.</p>
        <p>Potvrzení jsme poslali na ${w.email}.</p>
      </div>
      <h2>Co bude dál</h2>
      ${steps(chrome)}
      <p><a href="/">Zpět do obchodu</a></p>
    </div>`;
  return shopLayout('Odstoupení jsme přijali', chrome, body);
}
