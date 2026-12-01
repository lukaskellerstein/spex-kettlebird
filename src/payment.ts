import type { IncomingMessage, ServerResponse } from 'node:http';

// The one payment interface of the store (spec 002, A6 and D1). The store starts a payment,
// sends the person to the provider's page, and later asks the provider for the result.
// A real provider can replace the fake one by implementing this interface.

export type PaymentStatus = 'pending' | 'paid' | 'cancelled' | 'failed';

export type PaymentRequest = {
  /** Whole koruny, with all tax. */
  amount: number;
  /** The store's own reference of the order. */
  reference: string;
  /** Where the provider sends the person back when the payment ends. */
  returnUrl: string;
};

export interface PaymentProvider {
  /** A short name, kept with each order. */
  readonly name: string;
  /** Starts a payment. Gives the provider's payment id and the page where the person pays. */
  start(request: PaymentRequest): Promise<{ id: string; payUrl: string }>;
  /** The result of a payment, asked from the provider. The store never takes it from the browser. */
  status(id: string): Promise<PaymentStatus>;
  /** A provider may serve its own pages in the app. Gives true when it answered the request. */
  pages?(req: IncomingMessage, res: ServerResponse, url: URL): Promise<boolean>;
}
