import { esc, layout } from './html.ts';
import type { Session } from './sessions.ts';
import { t } from './texts.ts';

/** The hidden field with the CSRF token. Every back office form that changes data has it (spec 003, A4). */
export function csrfField(token: string): string {
  return `<input type="hidden" name="csrf" value="${esc(token)}">`;
}

/** A back office page: the header has the sign-out button. */
export function adminPage(title: string, body: string, session: Session): string {
  const a = t.admin;
  const header = `<header><div><a href="/admin"><h1>${esc(t.storeName)}</h1></a><p>${esc(a.title)}</p></div><nav><span>${esc(a.signedInAs(session.email))}</span><form method="post" action="/admin/sign-out">${csrfField(session.csrf)}<button>${esc(a.signOut)}</button></form></nav></header>`;
  return layout(`${title} · ${a.title}`, body, header);
}

function bareHeader(): string {
  return `<header><div><h1>${esc(t.storeName)}</h1><p>${esc(t.admin.title)}</p></div></header>`;
}

/** The sign-in page: email and password. There is no sign-up (spec 003, A2). */
export function signInPage(token: string, email = '', wrong = false): string {
  const a = t.admin;
  const notice = wrong ? `<p class="notice">${esc(a.signInWrong)}</p>` : '';
  return layout(
    a.signInTitle,
    `<h2>${esc(a.signInTitle)}</h2>${notice}
<form class="admin" method="post" action="/admin/sign-in">${csrfField(token)}
<div class="field"><label for="email">${esc(a.email)}</label><input type="email" id="email" name="email" value="${esc(email)}" autocomplete="username" required></div>
<div class="field"><label for="password">${esc(a.password)}</label><input type="password" id="password" name="password" autocomplete="current-password" required></div>
<button>${esc(a.signIn)}</button>
</form>`,
    bareHeader(),
  );
}

/** A form with no CSRF token or a wrong one: nothing changed. */
export function formExpiredPage(): string {
  const a = t.admin;
  return layout(a.formExpiredTitle, `<h2>${esc(a.formExpiredTitle)}</h2><p>${esc(a.formExpiredText)}</p>`, bareHeader());
}

export function adminNotFoundPage(session: Session): string {
  return adminPage(t.notFoundTitle, `<h2>${esc(t.notFoundTitle)}</h2><p>${esc(t.notFoundText)}</p>`, session);
}
