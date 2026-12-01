// The legal pages (who runs the shop, terms, returns, privacy) and the VAT
// sentence. The owners write the texts in the back office: the law differs by
// country, and the facts (address, company number) are theirs. The texts live
// in the settings table, so no migration is needed.

import type { Db } from "./db.ts";
import { getSetting, setSetting } from "./settings.ts";

export type LegalPageId = "notice" | "terms" | "returns" | "privacy";

export type LegalPage = {
  id: LegalPageId;
  path: string;
  title: string;
  /** Tells the owners what belongs on the page. */
  hint: string;
};

export const LEGAL_PAGES: readonly LegalPage[] = [
  {
    id: "notice",
    path: "/legal-notice",
    title: "Legal notice",
    hint: "Who runs the shop: your names or company name, a postal address, an email address, and the company and VAT numbers if you have them.",
  },
  {
    id: "terms",
    path: "/terms",
    title: "Terms",
    hint: "The terms of sale: who sells, how an order and payment work, delivery times, what happens when an item is out of stock.",
  },
  {
    id: "returns",
    path: "/returns",
    title: "Returns",
    hint: "The right to cancel an order and send it back (in the EU usually 14 days), how to tell you, who pays the return post, and which items cannot go back (for example opened tea). The order confirmation email also carries this text.",
  },
  {
    id: "privacy",
    path: "/privacy",
    title: "Privacy",
    hint: "Which data you keep (name, address, email, phone), why, for how long, who else gets it (the payment service, the courier, the email service), and how a customer asks you to see or delete it.",
  },
];

/** The longest text one page can have. A long terms page is about 15 000 characters. */
export const MAX_LEGAL_TEXT = 40_000;

export function legalPage(id: LegalPageId): LegalPage {
  return LEGAL_PAGES.find((p) => p.id === id)!;
}

export function getLegalText(db: Db, id: LegalPageId): string {
  return getSetting(db, `legal_${id}`) ?? "";
}

export function setLegalText(db: Db, id: LegalPageId, text: string): void {
  setSetting(db, `legal_${id}`, text);
}

/**
 * "included": the shop is VAT-registered and the prices include VAT.
 * "none": the shop is not VAT-registered and charges no VAT.
 * null: not chosen yet. The store then says nothing about VAT.
 */
export type VatMode = "included" | "none";

export const VAT_CHOICES: readonly { mode: VatMode; label: string; note: string }[] = [
  { mode: "included", label: "We are registered for VAT. Our prices include VAT.", note: "All prices include VAT." },
  {
    mode: "none",
    label: "We are not registered for VAT. We charge no VAT.",
    note: "We are a small business and not registered for VAT, so we charge no VAT.",
  },
];

export function getVatMode(db: Db): VatMode | null {
  const v = getSetting(db, "vat_mode");
  return v === "included" || v === "none" ? v : null;
}

export function setVatMode(db: Db, mode: VatMode): void {
  setSetting(db, "vat_mode", mode);
}

/** The sentence customers see about VAT, or null when the owners have not chosen yet. */
export function vatNote(mode: VatMode | null): string | null {
  return VAT_CHOICES.find((c) => c.mode === mode)?.note ?? null;
}

/** What is still missing before the store can go live. Empty when all is done. */
export function missingLegal(db: Db): string[] {
  const missing = LEGAL_PAGES.filter((p) => getLegalText(db, p.id) === "").map((p) => `the ${p.title} page`);
  if (getVatMode(db) === null) missing.push("the VAT choice");
  return missing;
}
