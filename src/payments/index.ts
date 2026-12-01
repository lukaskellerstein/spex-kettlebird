import type { Config } from "../config.ts";
import type { PaymentProvider } from "./types.ts";
import { FakeProvider } from "./fake.ts";
import { StripeProvider } from "./stripe.ts";

export function makePaymentProvider(config: Config): PaymentProvider {
  if (config.payment.provider === "stripe") return new StripeProvider(config.payment.secretKey);
  return new FakeProvider(config.baseUrl);
}
