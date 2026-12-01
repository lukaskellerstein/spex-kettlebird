# Requirements: Kettlebird

**Defined:** 2026-12-01
**Core Value:** A visitor sees every product that Kettlebird sells — its photo, its short text, its price, and if it is in stock — without an email or a call.

## v1 Requirements

Requirements for milestone 001, "Store catalog". Each maps to one roadmap phase.

### Catalog

- [ ] **CAT-01**: Visitor sees the products in five groups, in this order: Green, Black, Oolong, Herbal, Teapots and cups
- [ ] **CAT-02**: Visitor does not see the heading of a group that has no products
- [ ] **CAT-03**: Visitor sees the name of each product on its card
- [ ] **CAT-04**: Visitor sees the photo of each product, with alt text; if a photo is missing, the card shows a placeholder and still shows
- [ ] **CAT-05**: Visitor sees the short text of each product (1 to 3 lines)
- [ ] **CAT-06**: Visitor sees the products in a group in the order that the owners set, the same on every page load

### Price

- [ ] **PRICE-01**: Visitor sees every price in Czech koruna, VAT included, with no decimals (for example `1 290 Kč`)
- [ ] **PRICE-02**: Visitor sees the package weight of each tea (for example `50 g`); teapots and cups show no weight
- [ ] **PRICE-03**: Visitor sees the price per kg of each tea, under its price (for example `3 780 Kč/kg`), as Czech law asks for packaged food

### Stock

- [ ] **STOCK-01**: Visitor sees "In stock" or "Out of stock" as text on every card
- [ ] **STOCK-02**: Visitor still sees a product that is out of stock — with its photo, name, text and price — in its normal place in the group

### Page

- [ ] **PAGE-01**: Visitor sees how to order today: the shop's email and phone are on the page
- [ ] **PAGE-02**: Visitor can use the page on a phone (360 px wide) and on a desktop
- [ ] **PAGE-03**: Visitor sees the full page with JavaScript turned off
- [ ] **PAGE-04**: Visitor sees "No products yet" instead of an error when the store has no products
- [ ] **PAGE-05**: Visitor sees all page labels in English; every label is in one file, so a later switch to Czech is a text change only

### Data

- [ ] **DATA-01**: On the first start, the store shows a few sample teas, teapots and cups from a seed file in the repo, and at least one of them is out of stock
- [ ] **DATA-02**: A restart of the store never adds, changes or removes products
- [ ] **DATA-03**: Visitor sees every product that is in the data file; a product with a wrong kind or a wrong price is refused when it is loaded, and it never drops off the page without a word

### Operations

- [ ] **OPS-01**: Owner starts the store with one command, and sees the store address, the path of the data file, and the product count
- [ ] **OPS-02**: Owner backs up the store with one command, also while the store runs; the backup is one file
- [ ] **OPS-03**: Owner restores a backup with one command; the command refuses to run while the store runs
- [ ] **OPS-04**: Owner follows a short README to start, stop, back up and restore the store

## v2 Requirements

Deferred. Tracked, but not in the 001 roadmap.

### Catalog extras (from research, cheap, not asked for in note 001)

- **EXTRA-01**: Visitor sees a brewing line on each tea (for example "80 °C · 3 min · 1 tsp / 250 ml")
- **EXTRA-02**: Visitor can jump to a group with links at the top of the page
- **EXTRA-03**: Visitor sees a short family intro at the top of the page
- **EXTRA-04**: Visitor sees the products that are in stock first in each group
- **EXTRA-05**: Visitor sees origin and tasting notes as separate fields
- **EXTRA-06**: Visitor can open a page for one product (`/tea/<slug>`)

### Later milestones

- **BASKET (002)**: Visitor puts products in a basket
- **CHECKOUT (003)**: Visitor gives a name, an address and an email, and gets an email that confirms the order; shipping only inside Czechia; no account
- **PAYMENT (004)**: Visitor pays online
- **BACKOFFICE (006, 007)**: Owners log in, add a tea, change its text, price and stock, and hide a tea that they stopped selling
- **ORDERS (later)**: Owners see the new orders and mark an order as shipped
- **SIZES (009)**: Each tea sells in 50 g, 100 g and 250 g, each with its own price and stock; teapots and cups have no sizes
- **GO-LIVE (not planned)**: Czech page text, seller identification (name, seat, IČO), hosting, domain

## Out of Scope

Explicitly excluded. Documented to prevent scope creep.

| Feature | Reason |
|---------|--------|
| Hide products that are out of stock | Breaks the core value: every product shows, with its stock state |
| Exact stock counts ("3 ks") | Shows the inventory, goes stale, makes tests brittle; in/out state is enough |
| Discount badges, "was" prices | Czech law needs the lowest price of the last 30 days for any discount; no price history exists |
| Ratings and reviews | Empty stars look worse than none; reviews need moderation and a verification notice |
| Search, filters, sort controls | 10 to 40 products; the groups already do the job |
| A JavaScript single-page app | More parts for two owners with no developer; server-rendered HTML is enough |
| Wishlist, "email me when in stock" | Needs accounts or collected emails (GDPR); accounts are excluded by design |
| A placeholder "Add to basket" button or size picker | A dead control promises what 002 and 009 have not specified |
| Other currencies, prices without VAT | The store sells only in Czechia, to consumers |
| Analytics, tracking, chat widgets | Bring cookie-consent and GDPR duties; no value for 001 |
| Customer accounts | By design: people buy without an account (`IDEA.md`) |
| Hosting, domain, go-live | Test project; the store runs on the developer machine (2026-12-01, list question 1=B) |

## Traceability

Which phases cover which requirements. Updated during roadmap creation.

| Requirement | Phase | Status |
|-------------|-------|--------|
| CAT-01 | Phase 1 | Pending |
| CAT-02 | Phase 2 | Pending |
| CAT-03 | Phase 1 | Pending |
| CAT-04 | Phase 2 | Pending |
| CAT-05 | Phase 2 | Pending |
| CAT-06 | Phase 1 | Pending |
| PRICE-01 | Phase 1 | Pending |
| PRICE-02 | Phase 2 | Pending |
| PRICE-03 | Phase 2 | Pending |
| STOCK-01 | Phase 1 | Pending |
| STOCK-02 | Phase 2 | Pending |
| PAGE-01 | Phase 2 | Pending |
| PAGE-02 | Phase 2 | Pending |
| PAGE-03 | Phase 2 | Pending |
| PAGE-04 | Phase 2 | Pending |
| PAGE-05 | Phase 2 | Pending |
| DATA-01 | Phase 1 | Pending |
| DATA-02 | Phase 1 | Pending |
| DATA-03 | Phase 1 | Pending |
| OPS-01 | Phase 1 | Pending |
| OPS-02 | Phase 3 | Pending |
| OPS-03 | Phase 3 | Pending |
| OPS-04 | Phase 3 | Pending |

**Coverage:**
- v1 requirements: 23 total
- Mapped to phases: 23
- Unmapped: 0 ✓

---
*Requirements defined: 2026-12-01*
*Last updated: 2026-12-01 after roadmap creation*
