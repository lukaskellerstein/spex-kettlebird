import { adminPage, csrfField } from './admin-pages.ts';
import { esc } from './html.ts';
import { MAX_ADDRESS, MAX_LEGAL, type SettingsErrors, type SettingsInput } from './settings-form.ts';
import type { Session } from './sessions.ts';
import { t } from './texts.ts';

/**
 * The settings page: shipping charge, free-shipping limit, terms text, privacy text, and the
 * sender address of the mails (spec 004, A4). A field with a problem shows its message, and the form keeps
 * what the owner typed. The form is multipart, so a long text is not cut by the size limit
 * of a plain form.
 */
export function settingsPage(session: Session, input: SettingsInput, errors: SettingsErrors = {}, saved = false): string {
  const a = t.admin;
  const error = (name: keyof SettingsInput) => (errors[name] ? `<p class="error">${esc(errors[name])}</p>` : '');
  const notice = Object.keys(errors).length > 0
    ? `<p class="notice">${esc(t.checkoutFormHasErrors)} ${esc(a.nothingSaved)}</p>`
    : saved
      ? `<p class="notice saved">${esc(a.settingsSaved)}</p>`
      : '';
  const text = (name: 'terms' | 'privacy', label: string) =>
    `<div class="field"><label for="${name}">${esc(label)}</label><textarea id="${name}" name="${name}" rows="12" maxlength="${MAX_LEGAL}">${esc(input[name])}</textarea><p class="hint">${esc(a.legalHint)}</p>${error(name)}</div>`;
  return adminPage(
    a.settings,
    `<h2>${esc(a.settings)}</h2>${notice}
<form class="admin" method="post" action="/admin/settings" enctype="multipart/form-data">${csrfField(session.csrf)}
<div class="field"><label for="shipping">${esc(a.shippingLabel)}</label><input type="number" min="0" step="1" inputmode="numeric" id="shipping" name="shipping" value="${esc(input.shipping)}" required>${error('shipping')}</div>
<div class="field"><label for="free_shipping_over">${esc(a.freeOverLabel)}</label><input type="number" min="0" step="1" inputmode="numeric" id="free_shipping_over" name="free_shipping_over" value="${esc(input.free_shipping_over)}"><p class="hint">${esc(a.freeOverHint)}</p>${error('free_shipping_over')}</div>
${text('terms', a.termsLabel)}
${text('privacy', a.privacyLabel)}
<div class="field"><label for="mail_from">${esc(a.mailFromLabel)}</label><input type="email" id="mail_from" name="mail_from" value="${esc(input.mail_from)}" maxlength="${MAX_ADDRESS}" required>${error('mail_from')}</div>
<button>${esc(a.save)}</button>
</form>`,
    session,
  );
}
