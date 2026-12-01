import crypto from 'node:crypto';
import { nowIso, type Db } from '../db.ts';
import { formatCzk } from '../format.ts';
import { html } from '../http/html.ts';
import { HttpError, formString, htmlReply, redirect, type Route } from '../http/router.ts';
import type {
  CreatePaymentInput,
  CreatedPayment,
  Notification,
  PaymentProvider,
  PaymentStatus,
} from './provider.ts';

type FakePaymentRow = {
  id: string;
  amount: number;
  currency: string;
  description: string;
  return_url: string;
  notify_url: string;
  status: PaymentStatus;
};

const OUTCOMES: Record<string, PaymentStatus> = {
  pay: 'paid',
  fail: 'failed',
  cancel: 'cancelled',
};

/**
 * A payment provider in test mode. It runs offline, inside this app, and moves
 * no money. It serves its own "payment gateway" page at /testovaci-brana/:id
 * where you pick the outcome: paid, failed or cancelled. Then it notifies the
 * store and sends the customer back, like a real provider does.
 */
export class FakePaymentProvider implements PaymentProvider {
  readonly name = 'fake';
  readonly routes: Route[];
  readonly #db: Db;
  readonly #baseUrl: () => string;
  readonly #shopName: string;

  constructor(options: { db: Db; baseUrl: () => string; shopName: string }) {
    this.#db = options.db;
    this.#baseUrl = options.baseUrl;
    this.#shopName = options.shopName;
    this.routes = [
      { method: 'GET', path: '/testovaci-brana/:id', handler: (ctx) => this.#page(ctx.params.id!) },
      {
        method: 'POST',
        path: '/testovaci-brana/:id',
        handler: async (ctx) => this.#decide(ctx.params.id!, formString(await ctx.body(), 'outcome')),
      },
    ];
  }

  async createPayment(input: CreatePaymentInput): Promise<CreatedPayment> {
    const id = `fake_${crypto.randomBytes(12).toString('hex')}`;
    const now = nowIso();
    this.#db
      .prepare(
        `INSERT INTO fake_payments (id, amount, currency, description, return_url, notify_url, status, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, 'pending', ?, ?)`,
      )
      .run(id, input.amount, input.currency, input.description, input.returnUrl, input.notifyUrl, now, now);
    return { paymentId: id, redirectUrl: `${this.#baseUrl()}/testovaci-brana/${id}` };
  }

  async getStatus(paymentId: string): Promise<PaymentStatus> {
    const row = this.#find(paymentId);
    if (!row) throw new Error(`Unknown fake payment ${paymentId}`);
    return row.status;
  }

  async cancel(paymentId: string): Promise<void> {
    this.#setStatus(paymentId, 'cancelled');
  }

  paymentIdFromNotification(notification: Notification): string | null {
    const id = new URLSearchParams(notification.rawBody.toString('utf8')).get('paymentId');
    return id !== null && /^fake_[0-9a-f]{24}$/.test(id) ? id : null;
  }

  #find(id: string): FakePaymentRow | null {
    return (this.#db.prepare('SELECT * FROM fake_payments WHERE id = ?').get(id) as FakePaymentRow | undefined) ?? null;
  }

  /** Changes a pending payment only. A closed payment stays as it is. */
  #setStatus(id: string, status: PaymentStatus): boolean {
    const r = this.#db
      .prepare(`UPDATE fake_payments SET status = ?, updated_at = ? WHERE id = ? AND status = 'pending'`)
      .run(status, nowIso(), id);
    return r.changes === 1;
  }

  #page(id: string) {
    const p = this.#find(id);
    if (!p) throw new HttpError(404, 'Platba nenalezena.');
    const body = html`
      <div class="gateway">
        <p class="gateway-badge">TESTOVACÍ REŽIM — žádné skutečné peníze</p>
        <h1>Platební brána</h1>
        <dl class="gateway-facts">
          <dt>Obchodník</dt><dd>${this.#shopName}</dd>
          <dt>Popis</dt><dd>${p.description}</dd>
          <dt>Částka</dt><dd class="gateway-amount">${formatCzk(p.amount)}</dd>
        </dl>
        ${
          p.status === 'pending'
            ? html`
              <form method="post" class="gateway-actions">
                <button name="outcome" value="pay" class="button">Zaplatit</button>
                <button name="outcome" value="fail" class="button secondary">Platba selže</button>
                <button name="outcome" value="cancel" class="button secondary">Zrušit platbu</button>
              </form>
              <p class="muted">Vyberte, jak má testovací platba dopadnout.</p>`
            : html`
              <p>Tato platba je už uzavřená (${p.status}).</p>
              <p><a class="button" href="${p.return_url}">Zpět do obchodu</a></p>`
        }
      </div>`;
    return htmlReply(html`<!doctype html>
      <html lang="cs">
        <head>
          <meta charset="utf-8">
          <meta name="viewport" content="width=device-width, initial-scale=1">
          <title>Testovací platební brána</title>
          <link rel="stylesheet" href="/static/style.css">
        </head>
        <body class="gateway-body">${body}</body>
      </html>`);
  }

  async #decide(id: string, outcome: string) {
    const p = this.#find(id);
    if (!p) throw new HttpError(404, 'Platba nenalezena.');
    const status = OUTCOMES[outcome];
    if (!status) throw new HttpError(400, 'Neznámý výsledek platby.');
    if (this.#setStatus(id, status)) await this.#notify(p.notify_url, id);
    return redirect(p.return_url);
  }

  /** Like a real provider: a background call to the store. A failure here is fine — the return URL also checks. */
  async #notify(url: string, paymentId: string): Promise<void> {
    try {
      await fetch(url, {
        method: 'POST',
        body: new URLSearchParams({ paymentId }),
        signal: AbortSignal.timeout(3000),
      });
    } catch (err) {
      console.warn('Fake payment provider: notification failed:', (err as Error).message);
    }
  }
}
