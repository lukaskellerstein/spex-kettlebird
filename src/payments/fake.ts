// A pretend payment service for development and tests.
// It shows a page with "Pay" and "Cancel" buttons. No money moves.

import { randomBytes } from "node:crypto";
import type { CheckoutRequest, CheckoutResult, PaymentProvider, PaymentState, PaymentStatus } from "./types.ts";

export type FakePayment = {
  ref: string;
  request: CheckoutRequest;
  state: PaymentState;
};

export class FakeProvider implements PaymentProvider {
  readonly name = "fake" as const;
  readonly payments = new Map<string, FakePayment>();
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

  /** The customer pressed "Pay" (or a test says so). */
  pay(ref: string): FakePayment | null {
    const p = this.payments.get(ref);
    if (!p || p.state !== "open") return null;
    p.state = "paid";
    return p;
  }
}
