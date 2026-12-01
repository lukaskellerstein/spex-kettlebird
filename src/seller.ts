import type { Db } from './db.ts';

/**
 * Who sells. Czech law wants these facts on the web, in the terms and in the
 * order confirmation. The owners fill them in the back office.
 */
export type Seller = {
  /** Full name of the trader, or the company name. */
  name: string;
  /** IČO: 8 digits with a check digit. */
  ico: string;
  vatPayer: boolean;
  /** DIČ, for example CZ12345678. Needed only for a VAT payer. */
  dic: string;
  /** Registered office or place of business. One line per address line. */
  address: string;
  /** Entry in a public register, for example "Zapsán v živnostenském rejstříku." Optional. */
  register: string;
  phone: string;
  /** Where customers send goods back. Empty: the same as address. */
  returnAddress: string;
  /** Working days from payment to dispatch. */
  deliveryDays: number;
};

export const EMPTY_SELLER: Seller = {
  name: '',
  ico: '',
  vatPayer: false,
  dic: '',
  address: '',
  register: '',
  phone: '',
  returnAddress: '',
  deliveryDays: 5,
};

export function getSeller(db: Db): Seller {
  const row = db.prepare(`SELECT value FROM settings WHERE key = 'seller'`).get() as { value: string } | undefined;
  if (!row) return { ...EMPTY_SELLER };
  return { ...EMPTY_SELLER, ...(JSON.parse(row.value) as Partial<Seller>) };
}

export function saveSeller(db: Db, seller: Seller): void {
  db.prepare(
    `INSERT INTO settings (key, value) VALUES ('seller', ?)
     ON CONFLICT (key) DO UPDATE SET value = excluded.value`,
  ).run(JSON.stringify(seller));
}

/** Labels of the required facts that are still empty. Empty list: the store can go live. */
export function missingSellerFacts(seller: Seller): string[] {
  const missing: string[] = [];
  if (!seller.name) missing.push('jméno nebo název prodávajícího');
  if (!seller.ico) missing.push('IČO');
  if (!seller.address) missing.push('sídlo');
  if (seller.vatPayer && !seller.dic) missing.push('DIČ');
  return missing;
}

/** Czech IČO: 8 digits, the last one is a check digit (weights 8…2, modulo 11). */
export function validIco(ico: string): boolean {
  if (!/^\d{8}$/.test(ico)) return false;
  let sum = 0;
  for (let i = 0; i < 7; i++) sum += Number(ico[i]) * (8 - i);
  const rest = sum % 11;
  const check = rest === 0 ? 1 : rest === 1 ? 0 : 11 - rest;
  return Number(ico[7]) === check;
}

/** The address on one line, for the footer: "Dlouhá 12, 110 00 Praha 1". */
export function oneLine(address: string): string {
  return address
    .split('\n')
    .map((l) => l.trim())
    .filter(Boolean)
    .join(', ');
}

export function returnAddressOf(seller: Seller): string {
  return seller.returnAddress || seller.address;
}

export type SellerForm = Record<keyof Seller, string>;

export function sellerFormValues(seller: Seller): SellerForm {
  return {
    ...seller,
    vatPayer: seller.vatPayer ? '1' : '',
    deliveryDays: String(seller.deliveryDays),
  };
}

/** Checks the back office form. Fields may stay empty while the store is not live. */
export function parseSellerForm(values: SellerForm): { seller: Seller; errors: string[] } {
  const clean = (v: string, max: number) => v.trim().slice(0, max);
  const multi = (v: string) =>
    v
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter(Boolean)
      .join('\n')
      .slice(0, 300);
  const errors: string[] = [];
  const ico = values.ico.replace(/\s/g, '');
  const dic = values.dic.replace(/\s/g, '').toUpperCase();
  const days = Number(values.deliveryDays);
  if (ico && !validIco(ico)) errors.push('IČO má 8 číslic a poslední je kontrolní. Zkontrolujte ho prosím.');
  if (dic && !/^CZ\d{8,10}$/.test(dic)) errors.push('DIČ má tvar CZ a 8 až 10 číslic, například CZ12345678.');
  if (values.vatPayer === '1' && !dic) errors.push('Plátce DPH musí uvést DIČ.');
  if (!Number.isInteger(days) || days < 1 || days > 30) errors.push('Dodací lhůta je celé číslo od 1 do 30 pracovních dnů.');
  return {
    seller: {
      name: clean(values.name, 120),
      ico,
      vatPayer: values.vatPayer === '1',
      dic,
      address: multi(values.address),
      register: clean(values.register, 200),
      phone: clean(values.phone, 40),
      returnAddress: multi(values.returnAddress),
      deliveryDays: Number.isInteger(days) ? days : EMPTY_SELLER.deliveryDays,
    },
    errors,
  };
}
