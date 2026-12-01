// A pretend payment service for development and tests.
// It shows a page with "Pay" and "Cancel" buttons. No money moves.

import { randomBytes } from "node:crypto";
import type {
  CheckoutRequest,
  CheckoutResult,
  PaymentProvider,
  PaymentState,
  PaymentStatus,
  RefundRequest,
  RefundResult,
} from "./types.ts";

export type FakePayment = {
  ref: string;
  request: CheckoutRequest;
  state: PaymentState;
};

export class FakeProvider implements PaymentProvider {
  readonly name = "fake" as const;
  readonly payments = new Map<string, FakePayment>();
  /** Refunds by payment ref. */
  readonly refunds = new Map<string, RefundResult>();
  private readonly baseUrl: string;

  constructor(baseUrl: string) {
    this.baseUrl = baseUrl;
  }

  async createCheckout(request: CheckoutRequest): Promise<CheckoutResult> {
    const ref = `fake_${randomBytes(12).toString("hex")}`;
    this.payments.set(ref, { ref, request, state: "open" });
    return { ref, url: `${this.baseUrl}/fake-pay/${ref}` };
  }

  async getStatus(ref: string): Promise<PaymentStatus> {
    const p = this.payments.get(ref);
    // After a restart the fake service forgets everything: treat it as timed out.
    if (!p) return { state: "expired" };
    return { state: p.state, amountCents: p.request.totalCents, currency: p.request.currency };
  }

  async cancel(ref: string): Promise<void> {
    const p = this.payments.get(ref);
    if (p && p.state === "open") p.state = "expired";
  }

  async refund(ref: string, req: RefundRequest): Promise<RefundResult> {
    const before = this.refunds.get(ref);
    if (before) return { ...before, already: true };
    const p = this.payments.get(ref);
    // After a restart the fake service forgets its payments. No money moves, so refund anyway.
    if (p && p.state !== "paid") throw new Error(`Payment ${ref} is not paid, so there is nothing to refund.`);
    const refund: RefundResult = {
      ref: `fake_re_${randomBytes(8).toString("hex")}`,
      amountCents: p ? p.request.totalCents : req.totalCents,
      state: "succeeded",
      already: false,
    };
    this.refunds.set(ref, refund);
    return refund;
  }

  /** The customer pressed "Pay" (or a test says so). */
  pay(ref: string): FakePayment | null {
    const p = this.payments.get(ref);
    if (!p || p.state !== "open") return null;
    p.state = "paid";
    return p;
  }
}
