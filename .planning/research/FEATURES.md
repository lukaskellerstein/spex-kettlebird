# Feature Research

**Domain:** Small online store catalog (family loose-leaf tea shop, plus a few teapots and cups), selling in Czechia
**Researched:** 2026-12-01
**Confidence:** MEDIUM (tea-retail patterns: MEDIUM; Czech price-display law: MEDIUM, from the Ministry of Finance's official position paper read directly; out-of-stock UX: LOW-MEDIUM, because Baymard's listing-page guideline is paywalled; CZK formatting: HIGH, checked by hand on the target Node v26.1.0)

**Scope reminder:** Milestone 001 is the catalog page only. Every feature below has a **Milestone** tag:
- `001`: build now
- `001-opt`: cheap enough for 001, but optional
- `002`, `003`, `004`, `006/007`, `009`: later milestones, matching the spex notes
- `go-live`: needed only before a real public launch. Go-live is out of scope, because this is a test project.

---

## Feature Landscape

### Table Stakes (Users Expect These)

Visitors assume these exist. Without them a tea catalog feels broken, or it breaks Czech price-display rules.

| # | Feature | Why Expected | Complexity | Milestone | Notes |
|---|---------|--------------|------------|-----------|-------|
| T1 | **Products grouped by kind, in a fixed order with visible headings:** Green, Black, Oolong, Herbal, then "Teapots and cups" | Every tea shop looked at groups tea by type. Czech shops use "Zelené čaje", "Černé čaje", "Polozelené čaje / Oolongy" and "Bylinné čaje", and put teaware in a separate "Čajové nádobí" tree. | LOW | 001 | Store `kind` as a closed set, and keep the group order in code, not alphabetical. Decide what happens to a group with no products. Recommended: hide the heading, so the page never shows an empty "Oolong" section. |
| T2 | **Product name on every card** | Every listing has one. It is the anchor for the eye and for links. | LOW | 001 | **Gap:** PROJECT.md lists "photo, short text, price, stock" but no *name*. Add it to the requirements explicitly. |
| T3 | **Photo** with alt text, a fixed aspect ratio and a fallback image | A tea card without a picture reads as "not real". Alt text is basic accessibility. A fixed ratio stops the layout from jumping while images load. | LOW | 001 | Square or 4:3 crop, `loading="lazy"` below the fold, explicit `width` and `height`. Show a neutral placeholder if a seed photo is missing. The page must not break, because "every product shows" is the success metric. |
| T4 | **Short text** (1 to 3 lines: what it tastes like, or what it is) | Every tea listing has a teaser. Czech shops cut it with "…". | LOW | 001 | Plain text, no HTML, from the seed. Keep it short on purpose, so it fits on a card. A long description belongs on a product page (D4). |
| T5 | **Price in CZK, VAT included, Czech formatting:** `189 Kč`, `1 290 Kč` | Czech Prices Act §13: the selling price shown to a consumer must include VAT and all charges. Czech shops show whole crowns with no decimals (White Peony "389 Kč"). | LOW | 001 | Store money as an **integer** (haléře or whole Kč), never as a float. Format with `Intl.NumberFormat('cs-CZ', {style:'currency', currency:'CZK', maximumFractionDigits:0})`. On Node 26.1.0 this gives `1 290 Kč` with **U+00A0 non-breaking spaces** (checked by hand). |
| T6 | **Package weight on every tea**, e.g. "50 g" | Loose tea is sold by weight. "189 Kč" alone means nothing. Every tea retailer shows the weight, in the name ("- 75 g", Oriental.cz) or as a field. | LOW | 001 | **Gap / decision needed:** PROJECT.md has no weight in 001, because sizes come in 009. But a tea still has *one* package size in 001. Store `net_weight_g` with the price. In 009 that pair becomes one of three sizes. Teapots and cups have no weight. A capacity such as "0,5 l" can go in their short text. |
| T7 | **Unit price per kg on every tea**, e.g. `3 780 Kč/kg` | Czech law: packaged food must show a unit price (*měrná cena*) as well as the selling price, normally per 1 kg for solids. Per 100 g is allowed only where it is the general market custom, and one store must use the same unit for one product type. The unit price must be "unambiguous, easy to recognise and legible". Teapots and cups are non-food and are not on the non-food list (vyhláška 291/2024), so they need only the selling price. | LOW | 001 | Compute it as `price / weight × 1000`, rounded, and do not store it. Put it in small type under the price. Two real Czech tea shops leave it off their *cards* (observed). That is a market compliance gap, not something to copy. Even though this is a test project, it costs about 5 lines, and leaving it out builds a wrong habit into the data model. |
| T8 | **Stock state shown as text on every card:** "In stock" / "Out of stock" | Core value of 001. Czech convention is "Skladem" / "Vyprodáno" (or "Není skladem"). Users scan list pages a lot before they open products (Baymard #2369 issue statement). | LOW | 001 | Show the state as **text plus a visual cue**, never as colour or opacity alone (accessibility). The out-of-stock product stays on the page (PROJECT.md decision). Derive the state from a stock *quantity* (`qty > 0`), not a boolean. The basket (002) and sizes (009) need the quantity anyway. |
| T9 | **Out-of-stock card stays complete:** photo, name, text and price still shown | Hiding the price on sold-out items is a known theme option, and it frustrates people who come back later. PROJECT.md says the product "stays on the page". | LOW | 001 | Dim the photo a little and add the "Out of stock" badge. Keep the price legible: it is the legally required price information. |
| T10 | **Responsive single-column-to-grid layout** | Most small-shop visitors arrive on phones. Shopify forums are full of sold-out badges that break on mobile. | LOW-MED | 001 | CSS grid: 1 column on phones, 2 to 4 on wider screens. Test the badge and price lines at 360 px wide. |
| T11 | **Shop identity and a way to order** (header "Kettlebird", plus the shop's order email and phone) | **In 001 there is no basket.** A visitor who finds a tea in stock can only order the old way, by email or phone. A catalog with no way to act is a dead end (Baymard's "UX dead end"). | LOW | 001 | A short line in the header or footer: "To order, email … or call …". Take it from config or seed, not hard-coded. Demote it once checkout (003) ships. |
| T12 | **Server-rendered HTML that works without JavaScript; correct `<title>`, `lang` and headings** | A catalog page is a document. It should load instantly on a slow phone, and tests can read it directly. | LOW | 001 | One `<h1>` (the store), an `<h2>` for each group, and each card as an `<article>`. Set `<html lang>` to match the UI language (see T13). |
| T13 | **One UI language, with all labels in one place** | Czech consumer law (Act 634/1992 §11) requires written consumer information in **Czech**. Czech customers expect Czech. | LOW | 001 (centralise labels) / go-live (Czech copy) | **Open decision:** PROJECT.md quotes English labels ("Out of stock", "Teapots and cups"). Recommendation: keep English for 001 as specified, but put every visible label in one dictionary module. Switching to Czech before go-live is then a copy change, not a refactor. Flag this for the requirements step. |
| T14 | **Deterministic order inside a group** | Visitors and tests both need a stable page. The owners will want to choose what comes first. | LOW | 001 | Order by an explicit `sort_order` from the seed, then by name. See D2 for in-stock-first. |
| T15 | **Graceful empty and error states** | If the data file is empty or unreadable, the page should say so, not crash. | LOW | 001 | "No products yet" message. Log an error for an unreadable DB. |
| T16 | **Seller identification on the site** (business name, address, IČO) | Czech Civil Code §435: an entrepreneur's website must show name, seat and identification number. | LOW | go-live | Out of scope (no go-live). A footer slot for it is a 001-opt nicety. |
| T17 | **Add-to-basket on each card** | Every shop has one. | MED | **002** | **Do not render a disabled or placeholder button in 001** (see A9). |
| T18 | **Checkout:** name, address, email, confirmation email, Czech-only shipping, terms (VOP), ODR/ADR info | Standard Czech e-shop duties (Civil Code §1811–1820). | HIGH | **003** | Recorded here so it is not silently dropped. |
| T19 | **Online payment** | Expected by shoppers. | HIGH | **004** | Unknown to the owners. Needs its own research. |
| T20 | **Back office:** add, edit, hide product; change price and stock; owner login | Owners must run the store themselves. | HIGH | **006/007** | In 001 the seed file is the only data source. |
| T21 | **Sizes 50 / 100 / 250 g**, each with its own price, stock and unit price | Normal for loose-tea shops. | MED-HIGH | **009** | 001 card layout must allow it. See dependency notes. |

### Differentiators (Competitive Advantage)

These line up with Kettlebird's character: a small family shop, a few products, personal. Pick a few. Don't compete with Oriental.cz on breadth.

| # | Feature | Value Proposition | Complexity | Milestone | Notes |
|---|---------|-------------------|------------|-----------|-------|
| D1 | **Brewing line on each tea:** e.g. "80 °C · 3 min · 1 tsp / 250 ml" | The most-cited element on tea product pages. It makes the catalog useful, not just a list. Big shops bury it on detail pages. | LOW | 001-opt | Three optional seed fields (`brew_temp_c`, `brew_time_min`, `dose`), or free text. Herbal teas often use 100 °C. Teapots and cups don't have it. |
| D2 | **In-stock first within each group** | Visitors see what they can buy first. Common Shopify practice: sold-out items go to the end, but stay visible. | LOW | 001-opt | One `ORDER BY (qty > 0) DESC, sort_order, name`. This does not conflict with "out of stock stays visible". |
| D3 | **Origin and tasting notes as separate small fields:** e.g. "Japan · grassy, sweet" | Rishi, Tiesta and Good & Proper all show origin plus tasting notes. Tea buyers compare on these. | LOW | 001-opt / 006-007 | Can live in the short text for 001. Make them separate fields once the back office edits them. |
| D4 | **Product detail page / permalink per product:** `/tea/sencha` | Lets the owners link one tea in an email reply. It is the natural home for a long description, brewing and photos. Later the basket can link to it. | MED | after 001 (v1.x) | Needs a stable `slug` in the seed now. Adding the slug in 001 is free. |
| D5 | **Short family intro at the top** ("We are two people who…") | Small shops win on trust and personality, not on catalog size. | LOW | 001-opt | One paragraph from config. No CMS. |
| D6 | **Jump links to groups** (Green · Black · Oolong · Herbal · Teapots and cups) | One-tap navigation on mobile once the list grows past a screen or two. | LOW | 001-opt | Plain anchor links to `id`s on the group headings. |
| D7 | **"Caffeine-free" marker on herbal teas** | Common buyer question (Rishi notes that caffeine information belongs on each product). | LOW | 001-opt | It follows from `kind = herbal`, so no extra data is needed. Don't make health claims (see A8). |
| D8 | **Distinguish "Back soon" from "No longer sold"** | Baymard: temporarily out of stock and discontinued need different handling. Discontinued items should be clearly marked or removed. | MED | **006/007** | Needs the owners' hide action and maybe a restock note. In 001, "Out of stock" is the only state. |
| D9 | **Teapot ↔ tea cross-links** ("good for oolong") | Helps sell the few teapots. Baymard recommends alternatives and related items. | MED | later | Needs product pages (D4) and relationships in the data. |
| D10 | **schema.org Product / Offer markup** (`priceCurrency: CZK`, `availability: InStock/OutOfStock`) | Rich results in search. | LOW | go-live | Pointless without public hosting. |
| D11 | **"Only a few left" hint** | Creates urgency. Oriental.cz shows "Skladem (3 ks)". | LOW | later (002+) | Only once real stock changes through orders. See A2 for why not to show exact counts. |

### Anti-Features (Commonly Requested, Often Problematic)

| # | Feature | Why Requested | Why Problematic | Alternative |
|---|---------|---------------|-----------------|-------------|
| A1 | **Hide out-of-stock products** | "A cleaner page." | Directly breaks the 001 requirement and the success metric (every product shows, with correct stock state). Returning customers think the tea was discontinued. | Keep it visible with a text badge (T8, T9). Optionally sort it to the end of its group (D2). |
| A2 | **Exact stock counts** ("3 ks") | Looks precise; some Czech shops do it. | It exposes the business's inventory. The number goes stale between seed updates, and in a notebook-to-online transition the owners' counts won't be exact. It also makes tests brittle. | Show only the in/out state. Maybe "only a few left" later (D11). |
| A3 | **Discount badges, strike-through "was" prices, "-25 %"** | Every big shop has them. | Czech law requires the **lowest price of the previous 30 days** as the reference for any discount. Discount and price-information errors are among the ČOI's most frequent e-shop findings (113 price-information breaches in 2025). It needs price history in the data. | One honest price. If sales come later, add them with price history, in or after the back office. |
| A4 | **Ratings and reviews (stars)** | Social proof. | Empty stars ("0 out of 5" on White Peony cards) look worse than none. Reviews need collection, moderation and spam handling. Czech consumer law (2023 amendment) also requires telling users whether and how reviews are verified. *(From memory, LOW confidence; check before building.)* | The owners' own tasting notes (D3) and family voice (D5). |
| A5 | **Search, filters, sort controls** | "Real shops have them." | With 10 to 40 products, grouping already does the job. Controls add UI, state and tests for no gain. | Fixed groups (T1) plus jump links (D6). Revisit only if the catalog passes about 60 products. |
| A6 | **Client-side SPA / JS-rendered catalog** | "Modern." | More moving parts for two non-developer owners. Slower first paint on phones. Harder to test. Breaks without JS. | Server-rendered HTML (T12). Add progressive JS only when the basket (002) needs it. |
| A7 | **Wishlist / favourites / "email me when in stock"** | Common in Czech shops. | Wishlists need accounts, and accounts are excluded by design. Back-in-stock email means collecting addresses (GDPR, consent, sending email) before checkout email even exists (003). Baymard: these are weak as primary strategies anyway. | The contact line (T11): "Out of stock? Write to us." |
| A8 | **Health claims or "BIO/organic" badges in copy** | Marketing. | Organic labelling and health claims on food are regulated (EU organic logo rules, nutrition and health claims rules). Owners could break them without knowing. *(Domain knowledge, not researched in depth here; LOW.)* | Plain taste and origin descriptions. Let the owners decide claims when they write real copy. |
| A9 | **Placeholder or disabled "Add to basket" or size picker in 001** | "So it looks like a shop already." | A dead control is worse than no control. It promises behaviour 002 and 009 haven't specified. It also creates UI the later milestones would have to fight. | Show the contact line (T11) in 001. Add the real button in 002 and the real size picker in 009. |
| A10 | **Multi-currency / EUR price / VAT-exclusive toggle** | "Foreign customers", "businesses". | Ships only inside Czechia (003). B2C only. Showing prices without VAT to consumers breaks the selling-price rule. | CZK only, VAT included (T5). |
| A11 | **Analytics, tracking pixels, chat widgets** | "Know your visitors." | They bring a cookie-consent banner and GDPR duties, plus third-party scripts on a page that has none. They add nothing to the 001 core value. | None in 001. If ever needed, use server-side request counts. |
| A12 | **Quick-view modals, product compare, image carousels on cards** | Seen on Oriental.cz. | Built for 1000-item catalogs. Noise for a family shop. Carousels hurt mobile. | One photo per card. More photos go on a product page later (D4). |
| A13 | **Storing prices as floats, or storing the formatted string** | Easy. | Rounding errors in totals once the basket (002) sums prices. Formatted strings can't be computed with. | Integer money plus one formatter function (T5). |

---

## Feature Dependencies

```
[T1 Kind groups] ──requires──> closed `kind` set + fixed group order (in code)
[T5 CZK price] ──requires──> integer money field + single cs-CZ formatter
[T7 Unit price/kg] ──requires──> [T6 Package weight] ──requires──> [T5 price]
[T8 Stock state] ──requires──> stock quantity per sellable item
[D2 In-stock first] ──requires──> [T8] and [T14 deterministic order]
[T9 OOS card complete] ──requires──> [T8]
[D4 Product page] ──requires──> stable `slug` (add in 001 seed)
[D9 Teapot↔tea links] ──requires──> [D4]
[D8 Back soon vs discontinued] ──requires──> back office hide action (006/007)
[D11 Few left] ──requires──> real stock movement (002 basket / 003 checkout)

[T17 Basket 002] ──requires──> [T5 integer money] + [T8 stock quantity] (not boolean)
[T21 Sizes 009] ──restructures──> {price, weight, stock, unit price} from product → size
        └── card must then show 3 offer lines, or a "from X Kč" price
[T11 Contact-to-order] ──superseded-by──> [T18 Checkout 003] (demote, don't delete)
[T13 Centralised labels] ──enables──> Czech translation before go-live

[A3 Discount badges] ──conflicts──> simple data model (needs 30-day price history)
[A9 Placeholder basket/size UI] ──conflicts──> clean 002/009 specification
[A1 Hide OOS] ──conflicts──> 001 success metric
[Back-office "hide" flag 006/007] ──must-be-defined-against──> 001 "every product shows" metric
```

### Dependency Notes

- **Unit price requires package weight, and weight must sit next to price:** price, weight, stock and unit price describe one *offer*, not the product as a whole. In 001 each tea has exactly one offer. In 009 a tea has three (50/100/250 g), and teapots and cups keep one with no weight. Modelling `{price, weight, stock}` as a unit now (one sellable item per product in 001) is the cheapest way to honour the "sizes later without a rewrite" constraint. The *card* should render this "offer line" (price · weight · unit price · stock) as one component, which 009 can repeat three times.
- **Stock quantity, not a boolean:** the basket (002) has to check and decrement stock, and sizes (009) give each size its own stock. A boolean `in_stock` would be replaced twice. Store a quantity and *derive* the in/out label.
- **What "in stock" means for a sized tea (009):** decide then whether the card says "In stock" when *any* size is in stock, and marks sizes individually. 001 does not need the answer, but must not assume one stock value per product forever.
- **Hide flag versus the success metric:** the back office (006/007) adds "hide a tea we stopped selling". If 001 adds an `active`/`hidden` column early, the metric becomes "every *non-hidden* product shows". Simplest: don't add the column in 001.
- **Contact line bridges to checkout:** T11 is the only way to buy in 001 and 002. Keep it until 003 ships, then move it to the footer.
- **Labels in one module:** both the English or Czech decision (T13) and future label changes ("Vyprodáno" vs "Není skladem") touch every card. Centralising them now is what makes them cheap later.

---

## MVP Definition

### Launch With (001)

- [ ] **T1** Groups Green → Black → Oolong → Herbal → Teapots and cups, each with a heading. Empty groups hidden.
- [ ] **T2** Product name on every card. *(Missing from PROJECT.md; add.)*
- [ ] **T3** Photo with alt text, fixed ratio and fallback.
- [ ] **T4** Short text.
- [ ] **T5** Price in CZK, VAT included, integer money, `cs-CZ` format with no decimals (`1 290 Kč`).
- [ ] **T6** Package weight on every tea. *(Missing from PROJECT.md; decision needed. Strongly recommended.)*
- [ ] **T7** Unit price per kg on every tea (computed). *(Czech legal norm; strongly recommended.)*
- [ ] **T8/T9** "In stock" / "Out of stock" as text. The out-of-stock card stays complete.
- [ ] **T10** Responsive layout. The badge works at 360 px.
- [ ] **T11** "How to order" contact line (email/phone from config).
- [ ] **T12** Server-rendered semantic HTML that works without JS.
- [ ] **T13** All visible labels in one module (language decision recorded).
- [ ] **T14** Deterministic order inside each group (`sort_order`, then name).
- [ ] **T15** Empty-catalog message. One missing photo doesn't break the page.
- [ ] Seed fields to include now even though nothing uses them yet: `slug` (for D4).

### Add After Validation (001-opt, cheap, pick at most 2 or 3)

- [ ] **D2** In-stock first within each group: when the owners find sold-out items crowd the top.
- [ ] **D1** Brewing line on teas: when the owners want the page to be more than a price list.
- [ ] **D6** Jump links: when the page passes about 2 phone screens.
- [ ] **D5** Family intro paragraph: cheap charm, any time.

### Future Consideration (later milestones, recorded, not dropped)

- [ ] **T17** Add to basket: **002**
- [ ] **T18** Checkout, confirmation email, Czech shipping, terms, ODR info: **003**
- [ ] **T19** Online payment: **004**
- [ ] **T20** Back office: edit, hide, price, stock, owner login: **006/007**
- [ ] **D8** "Back soon" vs "No longer sold": with **006/007**
- [ ] Order list and "mark as shipped": later milestone
- [ ] **T21** Sizes 50/100/250 g with per-size price, stock and unit price: **009**
- [ ] **D4** Product detail pages; **D9** cross-links: after 001, when the owners want to link single teas
- [ ] **D11** "Only a few left": after 002/003, when stock really moves
- [ ] **T16** Seller identification footer; **T13** Czech copy; **D10** structured data: **go-live** (not planned)
- [ ] Customer accounts: **never** (excluded by design in IDEA.md)

---

## Feature Prioritization Matrix

| Feature | User Value | Implementation Cost | Priority |
|---------|------------|---------------------|----------|
| T1 Kind groups in fixed order | HIGH | LOW | P1 |
| T2 Name | HIGH | LOW | P1 |
| T3 Photo + alt + fallback | HIGH | LOW | P1 |
| T4 Short text | HIGH | LOW | P1 |
| T5 CZK price, integer money | HIGH | LOW | P1 |
| T6 Package weight (teas) | HIGH | LOW | P1 |
| T7 Unit price per kg (teas) | MEDIUM (legal) | LOW | P1 |
| T8/T9 Stock state, OOS stays | HIGH | LOW | P1 |
| T10 Responsive | HIGH | LOW-MED | P1 |
| T11 How-to-order contact | HIGH (only way to buy in 001) | LOW | P1 |
| T12 SSR semantic HTML | MEDIUM | LOW | P1 |
| T13 Central labels | MEDIUM | LOW | P1 |
| T14 Deterministic order | MEDIUM | LOW | P1 |
| T15 Empty/error states | MEDIUM | LOW | P1 |
| D2 In-stock first | MEDIUM | LOW | P2 |
| D1 Brewing line | MEDIUM | LOW | P2 |
| D6 Jump links | MEDIUM | LOW | P2 |
| D5 Family intro | MEDIUM | LOW | P2 |
| D3 Origin/tasting fields | MEDIUM | LOW | P2 |
| D7 Caffeine-free marker | LOW | LOW | P3 |
| D4 Product page | MEDIUM | MEDIUM | P3 (after 001) |
| D10 Structured data | LOW (no hosting) | LOW | P3 (go-live) |

**Priority key:**
- P1: Must have for 001
- P2: Should have, add if cheap within 001
- P3: Later

---

## Competitor Feature Analysis

| Feature | Oriental.cz (large CZ tea/lifestyle shop) | White Peony (mid-size CZ tea shop) | Rishi / Tiesta (international tea brands) | Kettlebird 001 approach |
|---------|-------------------------------------------|------------------------------------|-------------------------------------------|-------------------------|
| Grouping | Deep tree: "Zelené čaje", "Černé čaje", "Polozelené čaje - oolongy", "Bylinné čaje" + 10 more. Teaware in a separate top-level tree | "Čaj podle druhu" with 7 kinds. Teaware in a separate tree | Collections by type and origin | One page, 5 fixed groups. Teaware last |
| Name | Includes weight ("- 75 g") | Name only | Name | Name; weight as its own field |
| Photo | Yes, second image on hover | Yes, second image on hover | Yes | One photo, no hover swap |
| Short text | 1–3 line teaser with "…" | English teaser with "…" | Description + tasting notes + origin | Short text (tasting notes optional, D3) |
| Price | EUR view seen "7,06 €"; discount badges | "389 Kč", no decimals | USD | "189 Kč", no decimals, no discounts |
| Unit price / kg | Not on card | Not on card | n/a (US) | **On card** for teas (Czech legal norm) |
| Stock | "Skladem (3 ks)" exact count | Not on card | Sold-out badge | "In stock" / "Out of stock" text, no count |
| Ratings | Stars | Stars, often "0 out of 5" | Some | None (A4) |
| Buy action | "Do košíku", compare, favourites, quick view | "Přidat do košíku", wishlist | Add to cart | Contact line in 001. Basket in 002 |
| Brewing info | Product page | Product page | Product page (temp/time/dose) | Optional short line on card (D1) |

**Takeaway:** the big Czech shops compete on breadth and conversion features (badges, ratings, compare, quick view). A two-person shop cannot win there, and it shouldn't try. Kettlebird wins on a calm, complete, *honest* card: name, photo, text, price, weight, unit price and stock, plus a human contact line and the owners' own tea knowledge.

---

## Open Questions for Requirements

1. **Package weight in 001 (T6/T7):** confirm every 001 tea has one package weight shown with its price. Recommended: yes.
2. **UI language (T13):** English labels as written in PROJECT.md, or Czech ("Skladem" / "Vyprodáno", "Konvice a šálky")? Recommended: English for 001, all labels centralised, Czech before any go-live.
3. **Ordering inside groups (T14/D2):** owner `sort_order` only, or in-stock first?
4. **Contact line content (T11):** which email and phone go in the config? Placeholders are fine for the test project.
5. **Empty group behaviour (T1):** hide the heading (recommended) or show "Nothing here yet".

---

## Sources

- Ministry of Finance CZ, *Stanovisko k problematice označování zboží měrnými cenami při prodeji balených výrobků spotřebiteli od 1. ledna 2025* (O26 2024/2): read in full. Covers §13 of Prices Act 526/1990 as amended by 265/2024: packaged food must show unit price per 1 kg (100 g only by general market custom, consistent across one product type); non-food only if on vyhláška 291/2024; must be "jednoznačný, snadno rozpoznatelný a dobře čitelný". https://mf.gov.cz/assets/attachments/2024-11-06_Stanovisko-merne-ceny.pdf. MEDIUM per the classify-confidence seam. It is an official primary document, but MF notes it is not a binding interpretation.
- ARROWS, Major amendment to the Prices Act 265/2024: the selling price must include VAT and charges, and the price must be unambiguous and legible. https://arws.cz/en/news-at-arrows/major-amendment-to-the-prices-act-265-2024-coll (MEDIUM)
- CMS, Ecommerce in Czech Republic; COI e-commerce inspection reports (113 §12 price-information breaches in 2025). https://cms.law/en/int/expert-guides/ecommerce-in-cee/czech-republic ; https://coi.gov.cz/wp-content/uploads/2026/02/2026-02-25-e-commerce_2025.docx (MEDIUM)
- Act 634/1992 §11 (written consumer information in Czech). https://www.kurzy.cz/zakony/634-1992-zakon-o-ochrane-spotrebitele/paragraf-11/ (MEDIUM)
- Civil Code §435 (name, seat, IČO on a business website). https://www.podnikatel.cz/clanky/chybi-vam-na-webu-identifikacni-udaje/ (MEDIUM)
- Baymard, *Handling out-of-stock products* (UX dead end, about 30% leave, temporary vs discontinued, alerts only as supplement). https://baymard.com/blog/handling-out-of-stock-products. Listing-page guideline #2369 is paywalled, so the content is unverified. https://baymard.com/guidelines/2369-showing-that-items-are-out-of-stock (LOW-MEDIUM)
- Shopify community / Digismoothie: keep sold-out items visible with a badge, sort them to the end, test on mobile. https://www.digismoothie.com/blog/managing-sold-out-inventory (LOW)
- Tea product-listing content: Rishi, Tiesta, Brew Tea Co / Good & Proper listings (brewing temp, time, dose; origin; tasting notes; caffeine). https://rishi-tea.com/organic-loose-leaf-tea ; https://tiestatea.com/collections/single-origin-teas (MEDIUM)
- Czech tea-shop card anatomy, observed: Oriental.cz https://www.oriental.cz/ch/m/taiwan ; White Peony https://whitepeony.eu/cs/kategorie-produktu/tea/oolong/ (LOW: single observation each)
- CZK formatting: checked by hand on Node v26.1.0. `Intl.NumberFormat('cs-CZ',{style:'currency',currency:'CZK'})` returns `1 290,00 Kč` with U+00A0 separators; with `maximumFractionDigits:0` it returns `1 290 Kč` (HIGH)
- Reviews-verification disclosure (2023 CZ consumer-law amendment) and organic/health-claim rules: training knowledge, not re-verified in this session (LOW)

---
*Feature research for: small online loose-leaf tea store catalog (Czechia)*
*Researched: 2026-12-01*
