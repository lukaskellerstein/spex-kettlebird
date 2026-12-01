# Feature Specification: Store catalog

**Feature Branch**: `speckit/001-store-catalog`

**Created**: 2026-12-01

**Status**: Draft

**Input**: User description: "001 Store catalog. A visitor sees the teas, grouped by kind: green, black, oolong, herbal. Each tea shows a photo, a short text, a price, and if it is in stock. The app runs in a way that two people with no developer can run. Not this: no basket, checkout or payment (002, 003, 004), no sizes (009), no back office (006, 007), no hosting, domain or go-live — the store runs on the developer machine."

## Clarifications

### Session 2026-12-01

- Q: In which country does Kettlebird sell, and so in which currency are the prices? → A: Czechia, Czech koruna (CZK).
- Q: Are the picks from the feature note and the other defaults in Assumptions ok? → A: Yes, as written.

## User Scenarios & Testing *(mandatory)*

### User Story 1 - See the teas, grouped by kind (Priority: P1)

A visitor opens the store. They see one page with the teas in four groups, in
this order: green, black, oolong, herbal. Each tea shows its photo, its name, a
short text, and its price. The visitor learns what Kettlebird sells without an
email or a phone call.

**Why this priority**: This is the first page of the store, and the reason for
this feature. Today a customer cannot see what is for sale without asking
(IDEA.md#L4-L5, IDEA.md#L9-L10).

**Independent Test**: Start the store with the sample products. Open the store
page. Check that every sample tea is on the page, in the right group, with its
photo, name, text and price.

**Acceptance Scenarios**:

1. **Given** the store has sample teas of all four kinds, **When** a visitor opens the store, **Then** they see four groups with the headings "Green tea", "Black tea", "Oolong tea" and "Herbal tea", in this order.
2. **Given** a green tea "Sencha" with a photo, a short text and a price, **When** a visitor opens the store, **Then** "Sencha" shows in the "Green tea" group, with its photo, its text, and its price for one 100 g pack.
3. **Given** a group has more than one tea, **When** a visitor opens the store, **Then** the teas in that group are in alphabetical order by name.
4. **Given** a visitor on a phone, **When** they open the store, **Then** they can read every tea without scrolling sideways.

---

### User Story 2 - See if a product is in stock (Priority: P2)

A visitor sees, for every product, if Kettlebird has it in stock now. A product
that is out of stock stays on the page, with a clear "Out of stock" mark. So
the visitor knows that the product exists, and knows not to ask for it now.

**Why this priority**: After "what do you sell?", the next question a customer
asks today by email or phone is "do you have it?" (IDEA.md#L10-L11). This story
builds on story 1.

**Independent Test**: Start the store with one tea in stock and one tea with a
stock of 0. Open the store. Check that the first tea shows "In stock", the
second shows "Out of stock", and both stay on the page.

**Acceptance Scenarios**:

1. **Given** a tea with 12 packs in stock, **When** a visitor opens the store, **Then** the tea shows "In stock", and the page does not show the number 12.
2. **Given** a tea with 0 packs in stock, **When** a visitor opens the store, **Then** the tea stays in its group and shows "Out of stock".
3. **Given** a tea that is out of stock, **When** a visitor looks at it, **Then** the "Out of stock" mark is in words, not only a color or a faded photo.

---

### User Story 3 - The owners run the store without a developer (Priority: P2)

The two owners start the store, open it, and stop it again, with written steps
in plain words. They know where all the store data lives, so they can make a
copy of it and put the copy back.

**Why this priority**: "Whatever you build, two people must be able to run it"
(IDEA.md#L26-L27). Every later spec runs on this base. It comes after story 1,
because a developer can run the store while story 1 is built.

**Independent Test**: Give the written steps to a person who is not a
developer, on the computer that runs the store. With no other help, they start
the store, open the store page, stop the store, and copy the store data.

**Acceptance Scenarios**:

1. **Given** the store is stopped, **When** an owner follows the written start step, **Then** the store starts, and the steps say which address to open in a browser.
2. **Given** the store is running, **When** an owner follows the written stop step, **Then** the store stops.
3. **Given** the store starts for the first time, with no data yet, **When** a visitor opens the store, **Then** they see the sample products.
4. **Given** the store already has products, **When** it starts again, **Then** it keeps them, and does not load the sample products again.
5. **Given** the store cannot start (for example, another program already uses its address), **When** an owner starts it, **Then** they see a message in plain words that says what is wrong and what to do.
6. **Given** an owner made a copy of the store data, **When** they put the copy back and start the store, **Then** the store shows the same products as before.

---

### User Story 4 - See the teapots and cups (Priority: P3)

A visitor also sees the teapots and cups, in their own group "Teapots and
cups", after the four tea groups. Each one shows a photo, a name, a short text,
a price, and if it is in stock, the same as a tea.

**Why this priority**: Kettlebird sells "a few teapots and cups"
(IDEA.md#L3-L4), but the feature note asks for the teas first. This story is a
pick from the note's open questions, so it is easy to drop if the owners say no.

**Independent Test**: Start the store with one teapot and one cup in the sample
products. Open the store. Check that both show in a "Teapots and cups" group,
after "Herbal tea".

**Acceptance Scenarios**:

1. **Given** a teapot and a cup in the sample products, **When** a visitor opens the store, **Then** both show in the group "Teapots and cups", after the "Herbal tea" group, each with a price for one item.
2. **Given** a cup with a stock of 0, **When** a visitor opens the store, **Then** the cup shows "Out of stock", the same as a tea.

---

### Edge Cases

- A group has no products: the group does not show. The page has no empty heading.
- The store has no products at all: the page shows the message "No products yet", not an empty page.
- A product has no photo, or its photo cannot load: the product shows a placeholder image in the same space, and the page layout does not break.
- A product has a long short text: the page shows the whole text and does not cut it. Limits on text length come with the back office (007).
- A product name or text has special characters (for example "Pu'er", "Lapsang Souchong — smoky", "Matcha 抹茶"): the page shows them exactly as written.
- A sample product has an error (no name, no price, a price of 0 or less, a stock below 0, or an unknown group): on first start, the store does not start, and the message names the product and the error.
- The store cannot read its data when a visitor opens the page: the visitor sees a short message, "The store is closed for a moment. Please try again later.", and no technical error text.

## Requirements *(mandatory)*

### Functional Requirements

**The store page**

- **FR-001**: The store MUST show all products on one page, in groups. ← IDEA.md#L9-L10
- **FR-002**: The groups MUST be these five, in this order: "Green tea", "Black tea", "Oolong tea", "Herbal tea", "Teapots and cups".
- **FR-003**: Each product MUST belong to exactly one group.
- **FR-004**: Inside a group, products MUST be in alphabetical order by name.
- **FR-005**: Each product MUST show its photo, its name, its short text, and its price. ← IDEA.md#L10
- **FR-006**: A tea's price MUST show the pack it buys: one pack of 100 g. A teapot's or a cup's price is for one item.
- **FR-007**: Prices MUST show in Czech koruna (CZK), in whole korunas, written the Czech way: the number, a space, then "Kč", with a space between thousands (for example "189 Kč" and "1 290 Kč").
- **FR-008**: Each product MUST show "In stock" when its stock is 1 or more, and "Out of stock" when its stock is 0. ← IDEA.md#L10-L11
- **FR-009**: A product that is out of stock MUST stay on the page, in its group.
- **FR-010**: The stock mark MUST be in words. It MUST NOT rely only on a color or a faded photo.
- **FR-011**: The store MUST NOT show the stock count to visitors.
- **FR-012**: Each photo MUST have a text alternative (the product name), for visitors who use a screen reader.
- **FR-013**: A product with no photo, or a photo that cannot load, MUST show a placeholder image in the same space.
- **FR-014**: The page MUST work on a phone screen 360 px wide and on a desktop screen, with no sideways scrolling.
- **FR-015**: A group with no products MUST NOT show. If the store has no products at all, the page MUST show "No products yet".
- **FR-016**: If the store cannot read its data when a visitor opens the page, the visitor MUST see a short message in plain words, and no technical error text.
- **FR-017**: The page MUST NOT offer a basket, a buy button, a checkout, or a login. These come in 002, 003, 004 and 006.

**Running the store**

- **FR-018**: The store MUST start with one written step, and stop with one written step. ← IDEA.md#L26-L27
- **FR-019**: The written steps MUST be in plain words for a person who is not a developer, and MUST say which address to open in a browser.
- **FR-020**: All store data (products and their photos) MUST live in one place, so that one copy of that place is a full backup. The written steps MUST say how to make the copy and how to put it back.
- **FR-021**: On first start, with no data yet, the store MUST load the sample products that ship with it: at least 2 teas of each kind, at least 1 teapot and 1 cup, each with a photo and a text, and at least 1 product out of stock.
- **FR-022**: On every later start, the store MUST keep its existing products, and MUST NOT load the sample products again.
- **FR-023**: If a sample product has an error (no name, no price, a price of 0 or less, a stock below 0, or an unknown group), the store MUST NOT start, and MUST show which product is wrong and why.
- **FR-024**: If the store cannot start for any other reason, it MUST show a message in plain words that says what is wrong and what to do next.

### Key Entities

- **Product**: one thing that Kettlebird sells: a tea, a teapot, or a cup. It has a name, a group, a short text, a photo, a price, and a stock. For a tea, the price and the stock count packs of 100 g. For a teapot or a cup, they count items.
- **Group**: a kind of product. The list is fixed in this spec: "Green tea", "Black tea", "Oolong tea", "Herbal tea", "Teapots and cups". Each group has a name and a place in the order on the page.
- **Sample products**: the products that ship with the store. The store loads them once, on first start, when it has no data yet.

## Success Criteria *(mandatory)*

### Measurable Outcomes

- **SC-001**: A first-time visitor finds the price of a named tea, and if it is in stock, in under 30 seconds after they open the store.
- **SC-002**: 100% of the sample products show on the page, each in the right group, with a photo or a placeholder, a name, a text, a price, and a stock mark. No product shows in two groups.
- **SC-003**: The store page shows in full in under 2 seconds after a visitor opens it, on the computer that runs the store.
- **SC-004**: A person who is not a developer starts the store, opens the page, and stops the store in under 5 minutes, with only the written steps, on the first try.
- **SC-005**: A person who is not a developer copies the store data and puts it back in under 5 minutes, with only the written steps, and no product is lost.
- **SC-006**: On a phone screen 360 px wide, every product reads in full, with no sideways scrolling.
- **SC-007**: A tester finds every out-of-stock product on the page, and sees that it is out of stock without the help of color.

## Assumptions

**Picks from the open questions in the feature note.** These are defaults. Change them with `/speckit-clarify`.

- Teapots and cups show in the store, in their own group "Teapots and cups", after the four tea groups. They have no sizes (IDEA.md#L21).
- A product that is out of stock stays on the page, with an "Out of stock" mark.
- The first products come from sample data that ships with the store, because this is a test project.
- The technology is chosen in the plan, not in this spec. The note's pick is one small program with one data file. This spec asks only for what that pick gives: one thing to start, and one place to back up.

**Decided by the owner.**

- Kettlebird sells in Czechia. Prices are in Czech koruna (CZK). The checkout (003) ships only inside Czechia (IDEA.md#L13).

**Other defaults, not in the note.**

- Prices are in whole korunas, with no haléře, like most Czech online stores.
- Until sizes come (009), each tea sells in one pack of 100 g. 100 g is the middle one of the three later sizes (IDEA.md#L19-L20).
- Stock is a count of packs or items on hand. Visitors see only "In stock" or "Out of stock".
- The store has one language: English, the language of IDEA.md.
- The catalog is small: under 100 products. So one page with all groups is enough, with no search and no filters.
- Visitors need no account to see the store. The idea asks for no account even to buy (IDEA.md#L12).
- The store runs on one computer, the developer machine for now. "Two people must be able to run it" means that the written steps work for them on that computer.

**Out of scope.**

- Basket, checkout, payment, and the order email: 002, 003, 004.
- Sizes (50 g, 100 g, 250 g): 009.
- Back office (add, change or hide a product, change the stock): 006, 007. Until then, only a developer changes the products, through the sample data, on a store with no data yet.
- A separate page for one product.
- Hosting, a domain, go-live. The store runs on the developer machine (decided 2026-12-01, list question 1 = B).
