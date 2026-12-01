import type { Config } from '../config.ts';
import type { Db } from '../db.ts';
import { FakePaymentProvider } from './fake.ts';
import type { PaymentProvider } from './provider.ts';

/**
 * Picks the payment provider. Today there is only the fake one (test mode,
 * offline). A real provider goes here, chosen by configuration, for example:
 *
 *   if (process.env.PAYMENT_PROVIDER === 'gopay') return new GoPayProvider({ ... });
 */
export function createPaymentProvider(db: Db, config: Config): PaymentProvider {
  return new FakePaymentProvider({ db, baseUrl: () => config.baseUrl, shopName: config.shopName });
}
