import type { ReactNode } from 'react'

// Drafts (spec 002, D3). The owners fill in the [brackets] and have the text checked
// before the store opens.

function Draft({ title, children }: { title: string; children: ReactNode }) {
  return (
    <article className="legal">
      <h1>{title}</h1>
      <p role="note" className="draft">
        Draft — not checked by a lawyer and not yet valid. The text in [brackets] is still
        missing.
      </p>
      {children}
    </article>
  )
}

const SELLER =
  '[business name], [registered address], company ID (IČO) [number], registered in [register], email [address], phone [number]'

export function PrivacyPage() {
  return (
    <Draft title="Privacy">
      <h2>Who is responsible for your data</h2>
      <p>The controller of your personal data is Kettlebird: {SELLER}.</p>
      <h2>What we process, and why</h2>
      <ul>
        <li>
          Your name, address, email and what you ordered, to make and perform the contract with
          you (Article 6(1)(b) of Regulation (EU) 2016/679, the GDPR).
        </li>
        <li>
          Invoices and accounting records, because the law requires it, among others Act No.
          563/1991 Coll., on accounting (Article 6(1)(c)).
        </li>
        <li>
          Records needed to defend legal claims, in our legitimate interest (Article 6(1)(f)).
        </li>
      </ul>
      <p>
        Without your name, address and email we cannot accept an order. We do not use them for
        advertising and we make no automated decisions about you.
      </p>
      <h2>How long we keep it</h2>
      <p>[Periods for orders, accounting records and unpaid orders.]</p>
      <h2>Who gets it</h2>
      <p>
        [Carrier, payment provider, email and hosting providers, accountant.] [Any transfer
        outside the EU.]
      </p>
      <h2>Cookies and browser storage</h2>
      <p>
        The shop keeps your basket in your browser's storage, because it cannot work without it.
        Signing in to the back office of the shop uses what that sign-in needs. There are no
        tracking or advertising cookies and no analytics.
      </p>
      <h2>Your rights</h2>
      <p>
        You may ask for access to your data, its correction or erasure, restriction of its
        processing and a copy to take elsewhere, and you may object to processing based on
        legitimate interest. You may complain to the Office for Personal Data Protection (Úřad
        pro ochranu osobních údajů, uoou.gov.cz). Czech Act No. 110/2019 Coll., on the processing
        of personal data, also applies.
      </p>
    </Draft>
  )
}

export function TermsPage() {
  return (
    <Draft title="Terms and conditions">
      <h2>Seller</h2>
      <p>{SELLER}.</p>
      <p>
        These terms apply to purchases in this online shop. They follow Czech law, in particular
        the Civil Code (Act No. 89/2012 Coll.) and the Consumer Protection Act (Act No. 634/1992
        Coll.).
      </p>
      <h2>Ordering</h2>
      <p>
        No account is needed. By placing an order you offer to buy the goods in it and take on
        the obligation to pay. [When exactly the contract is concluded.]
      </p>
      <h2>Prices and payment</h2>
      <p>
        Prices are in Czech koruna (CZK). [Whether they include VAT.] The shipping charge is a
        flat amount for each order and is shown with the total before you order. You pay online.
        An order that is not paid is cancelled.
      </p>
      <h2>Delivery</h2>
      <p>We deliver inside Czechia only. [Carrier and delivery time.]</p>
      <h2>Defects and complaints</h2>
      <p>
        You may claim a defect that shows within two years of receiving the goods; for food, the
        best-before date on the package also matters. Send complaints to the seller. We confirm
        receipt and settle a consumer's complaint within 30 days unless we agree on longer.
      </p>
      <h2>Withdrawal</h2>
      <p>
        Consumers may withdraw within 14 days. See{' '}
        <a href="/withdrawal">withdrawal from the contract</a>.
      </p>
      <h2>Disputes</h2>
      <p>
        A consumer may take a dispute out of court to the Czech Trade Inspection Authority (Česká
        obchodní inspekce, adr.coi.cz).
      </p>
    </Draft>
  )
}

export function WithdrawalPage() {
  return (
    <Draft title="Withdrawal from the contract">
      <p>
        As a consumer you may withdraw from the contract within 14 days of receiving the goods,
        without giving a reason (section 1829 of the Civil Code, Act No. 89/2012 Coll.).
      </p>
      <h2>How</h2>
      <p>
        Tell us clearly, before the 14 days end, that you withdraw: {SELLER}. You may use the
        form below.
      </p>
      <h2>Returning the goods and the money</h2>
      <p>
        Send the goods back within 14 days of withdrawing. You pay the cost of returning them. We
        return what you paid, including the cheapest delivery we offer, within 14 days of your
        withdrawal, the same way you paid; we may wait until we have the goods or proof that you
        sent them. You are responsible for any loss of value from handling beyond what is needed
        to check the goods.
      </p>
      <h2>Exceptions</h2>
      <p>
        There is no right to withdraw for some goods (section 1837 of the Civil Code), among them
        goods that spoil quickly and sealed goods that cannot be returned for health or hygiene
        reasons once unsealed, such as [which teas, once opened].
      </p>
      <h2>Model withdrawal form</h2>
      <p>To: [business name, address, email]</p>
      <p>I withdraw from the contract for the purchase of these goods:</p>
      <ul>
        <li>Order number:</li>
        <li>Goods:</li>
        <li>Ordered on / received on:</li>
        <li>Name and address:</li>
        <li>Date and signature (signature only on paper):</li>
      </ul>
    </Draft>
  )
}
