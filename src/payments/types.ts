// The store talks to every payment service through this interface.

export type PaymentLine = { name: string; unitPriceCents: number; quantity: number };

export type CheckoutRequest = {
  orderId: number;
  orderNumber: string;
  email: string;
  lines: PaymentLine[];
  shippingCents: number;
  totalCents: number;
  currency: string;
  successUrl: string;
  cancelUrl: string;
  expiresAt: Date;
};

export type CheckoutResult = { ref: string; url: string };

/**
 * paid       - the money is ours
 * processing - the customer finished, a slow payment (bank transfer) is on its way
 * open       - the customer has not finished yet
 * failed     - the payment did not work and will not work
 * expired    - the payment page timed out or was cancelled
 */
export type PaymentState = "paid" | "processing" | "open" | "failed" | "expired";

export type PaymentStatus = { state: PaymentState; amountCents?: number; currency?: string };

export type RefundRequest = {
  orderId: number;
  orderNumber: string;
  /** The order total. Stripe ignores it and gives back what is left of the payment. */
  totalCents: number;
};

/** A refund that the payment service accepted. The money can take some days to reach the customer. */
export type RefundResult = {
  ref: string;
  amountCents: number;
  /** succeeded, pending, or requires_action (Stripe's words). */
  state: string;
  /** The money went back before this call, for example by hand in the Stripe dashboard. */
  already: boolean;
};

export interface PaymentProvider {
  readonly name: "fake" | "stripe";
  createCheckout(req: CheckoutRequest): Promise<CheckoutResult>;
  getStatus(ref: string): Promise<PaymentStatus>;
  /** Stop a payment from finishing. Best effort. */
  cancel(ref: string): Promise<void>;
  /** Give the whole payment back. Safe to call twice: the money goes back once. */
  refund(ref: string, req: RefundRequest): Promise<RefundResult>;
}
