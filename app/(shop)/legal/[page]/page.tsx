import { notFound } from "next/navigation";
import { shop } from "@/modules/platform/config";

const pages: Record<string, { title: string; body: string[] }> = {
  terms: {
    title: "Terms of sale",
    body: [
      `Orders are placed with ${shop.name} and paid by card through our payment provider.`,
      `We ship within ${shop.country} only. Prices include VAT. Shipping costs are shown before you pay.`,
      "An order is accepted when payment is confirmed. We confirm it by email.",
    ],
  },
  privacy: {
    title: "Privacy",
    body: [
      "We keep your name, address and email only to deliver your order and to meet legal duties.",
      "Card details are entered at our payment provider and never reach us.",
      "We do not create customer accounts and do not use your data for marketing.",
    ],
  },
  withdrawal: {
    title: "Withdrawal and returns",
    body: [
      "Please write to us after you receive your order if you want to return it.",
      "The exact withdrawal period and conditions for distance selling must be filled in by the owners.",
    ],
  },
};

export default async function LegalPage({ params }: { params: Promise<{ page: string }> }) {
  const { page } = await params;
  const p = pages[page];
  if (!p) notFound();
  return (
    <>
      <h1>{p.title}</h1>
      <p className="error">DRAFT TEXT — the shop owners must review and complete this page before the shop opens. It is not legal advice.</p>
      {p.body.map((t) => <p key={t}>{t}</p>)}
    </>
  );
}
