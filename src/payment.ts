/**
 * Payment goes through this one interface (spec 003, D3). The shop code asks a PaymentProvider and
 * never a concrete one. Only the local fake exists: no network, no account, no key.
 */
export type ChargeRequest = {
  /** Amount in hellers (1/100 CZK), VAT and shipping included. */
  amountHellers: number;
  currency: string;
  /** Our own reference, for example the basket session; never card data. */
  reference: string;
  /** A token from the payment step. The fake fails on the magic value FAKE_FAIL_TOKEN. */
  token?: string;
};

export type ChargeResult = { ok: true; paymentId: string } | { ok: false; reason: string };

export interface PaymentProvider {
  charge(req: ChargeRequest): Promise<ChargeResult>;
  /** Give the money back, for a payment that went through but whose order could not be saved. */
  refund(paymentId: string): Promise<void>;
}

/** Magic token: the fake payment fails when it gets this value. */
export const FAKE_FAIL_TOKEN = "fail";

export type FakeOptions = {
  /** "succeed" (default) or "fail". The magic token fails a payment even in "succeed" mode. */
  outcome?: "succeed" | "fail";
};

export type FakePayments = PaymentProvider & {
  /** Every request the fake has seen, oldest first. */
  readonly calls: readonly ChargeRequest[];
  /** Payment ids that were given back. */
  readonly refunds: readonly string[];
  outcome: "succeed" | "fail";
};

/** A local fake. It decides by its `outcome` setting or by the magic token, and does nothing else. */
export function createFakePayments(options: FakeOptions = {}): FakePayments {
  const calls: ChargeRequest[] = [];
  const refunds: string[] = [];
  let counter = 0;
  const fake: FakePayments = {
    calls,
    refunds,
    async refund(paymentId) {
      refunds.push(paymentId);
    },
    outcome: options.outcome ?? "succeed",
    async charge(req) {
      calls.push(req);
      if (fake.outcome === "fail" || req.token === FAKE_FAIL_TOKEN) {
        return { ok: false, reason: "The payment was declined." };
      }
      counter += 1;
      return { ok: true, paymentId: `fake-${counter}` };
    },
  };
  return fake;
}

/** The provider the app uses when none is given: the fake, set by KB_FAKE_PAYMENT=fail if wanted. */
export function defaultPayments(env: NodeJS.ProcessEnv = process.env): PaymentProvider {
  return createFakePayments({ outcome: env.KB_FAKE_PAYMENT === "fail" ? "fail" : "succeed" });
}
