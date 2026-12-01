import type { IncomingMessage, ServerResponse } from 'node:http';
import { randomBytes } from 'node:crypto';
import { esc, layout } from './html.ts';
import { readForm, redirect, sendHtml } from './http.ts';
import type { PaymentProvider, PaymentRequest, PaymentStatus } from './payment.ts';
import { t } from './texts.ts';

type FakeRecord = PaymentRequest & { status: PaymentStatus };

/**
 * The only payment provider for now: a fake in test mode (spec 002, D1). It runs in the
 * app, offline, and keeps its payments in memory. Its page at /fake-pay/<id> lets the
 * person pay or cancel. No money moves, and it needs no key and no account.
 */
export class FakePayment implements PaymentProvider {
  readonly name = 'fake';
  /** How many payments were started. Tests read it. */
  started = 0;
  private readonly payments = new Map<string, FakeRecord>();

  async start(request: PaymentRequest): Promise<{ id: string; payUrl: string }> {
    const id = randomBytes(16).toString('base64url');
    this.payments.set(id, { ...request, status: 'pending' });
    this.started++;
    return { id, payUrl: `/fake-pay/${id}` };
  }

  /** An unknown payment counts as failed. */
  async status(id: string): Promise<PaymentStatus> {
    return this.payments.get(id)?.status ?? 'failed';
  }

  /** Ends a pending payment. A payment that has ended does not change. */
  settle(id: string, status: Exclude<PaymentStatus, 'pending'>): void {
    const record = this.payments.get(id);
    if (record?.status === 'pending') record.status = status;
  }

  async pages(req: IncomingMessage, res: ServerResponse, url: URL): Promise<boolean> {
    const match = url.pathname.match(/^\/fake-pay\/([A-Za-z0-9_-]{22})$/);
    if (!match) return false;
    const id = match[1]!;
    const record = this.payments.get(id);
    if (req.method === 'POST') {
      const form = await readForm(req);
      if (!record) return false;
      const action = form.get('action');
      if (action === 'pay') this.settle(id, 'paid');
      if (action === 'cancel') this.settle(id, 'cancelled');
      redirect(res, record.returnUrl);
      return true;
    }
    if (!record || (req.method !== 'GET' && req.method !== 'HEAD')) return false;
    if (record.status !== 'pending') {
      redirect(res, record.returnUrl);
      return true;
    }
    const body = `<h2>${esc(t.fakePayTitle)}</h2>
<p class="notice">${esc(t.fakePayText)}</p>
<p class="amount">${esc(t.fakePayAmount)} <strong>${esc(t.price(record.amount))}</strong></p>
<form method="post" action="/fake-pay/${id}">
<button name="action" value="pay">${esc(t.fakePay)}</button>
<button name="action" value="cancel">${esc(t.fakeCancel)}</button>
</form>`;
    sendHtml(res, 200, layout(t.fakePayTitle, body));
    return true;
  }
}
