import type { Config } from "../config.ts";
import type { PaymentProvider } from "./types.ts";
import { FakeProvider } from "./fake.ts";

export function makePaymentProvider(config: Config): PaymentProvider {
  return new FakeProvider(config.baseUrl);
}
