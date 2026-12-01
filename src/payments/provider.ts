import type { IncomingHttpHeaders } from 'node:http';
import type { Route } from '../http/router.ts';

/**
 * The one interface between the store and an online payment provider.
 *
 * The flow is the same for every real provider (GoPay, Comgate, Stripe, …):
 *  1. The store calls createPayment() and sends the customer to redirectUrl.
 *  2. The customer pays on the provider's page.
 *  3. The provider sends the customer back to returnUrl, and also calls
 *     notifyUrl in the background.
 *  4. In both cases the store asks getStatus() — it never trusts the
 *     browser or the notification body alone.
 *
 * To add a real provider: implement this interface in a new file, and pick
 * it in src/payments/index.ts.
 */
export type PaymentStatus = 'pending' | 'paid' | 'failed' | 'cancelled';

export type CreatePaymentInput = {
  /** Order number that the customer sees, for example "KB-00042". */
  orderNumber: string;
  /** Amount in haléře (CZK × 100). */
  amount: number;
  currency: 'CZK';
  description: string;
  customerEmail: string;
  /** Where the provider sends the customer after payment. */
  returnUrl: string;
  /** Where the provider reports a change of the payment status. */
  notifyUrl: string;
};

export type CreatedPayment = {
  /** The provider's id for this payment. */
  paymentId: string;
  /** The provider's page where the customer pays. */
  redirectUrl: string;
};

/** A notification call as it arrived. Raw bytes, because some providers sign the exact body. */
export type Notification = {
  url: URL;
  headers: IncomingHttpHeaders;
  rawBody: Buffer;
};

export interface PaymentProvider {
  /** Short stable name, stored with each order, for example "fake" or "gopay". */
  readonly name: string;
  createPayment(input: CreatePaymentInput): Promise<CreatedPayment>;
  getStatus(paymentId: string): Promise<PaymentStatus>;
  /** Stops a payment that is still pending, so that it can no longer be paid. */
  cancel(paymentId: string): Promise<void>;
  /** Reads the payment id from a notification call. Returns null if the call is not valid. */
  paymentIdFromNotification(notification: Notification): string | null;
  /** Pages that this provider serves inside the store. Only the fake provider has them. */
  readonly routes?: Route[];
}
