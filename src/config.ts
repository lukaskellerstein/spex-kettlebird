/** Shop settings. Country, currency, shipping fee and VAT live here, not in the code (spec 003, D1, D2). */
export const config = {
  currency: "CZK",
  /** The only country we ship to. */
  country: "Czechia",
  /** Other spellings of the country that a customer may type. Compared in lower case. */
  countryAliases: ["czechia", "czech republic", "česko", "česká republika", "cesko", "ceska republika", "cz"],
  /** Flat shipping fee in hellers (1/100 CZK): 99 CZK. */
  shippingFeeHellers: 9900,
  /** Prices already include VAT. */
  pricesIncludeVat: true,
} as const;

export type Config = typeof config;
