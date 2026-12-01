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

export interface PaymentProvider {
  readonly name: "fake" | "stripe";
  createCheckout(req: CheckoutRequest): Promise<CheckoutResult>;
  getStatus(ref: string): Promise<PaymentStatus>;
  /** Stop a payment from finishing. Best effort. */
  cancel(ref: string): Promise<void>;
}
