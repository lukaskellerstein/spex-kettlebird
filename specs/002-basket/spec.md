# Feature Specification: Basket

**Feature Branch**: `speckit/002-basket`

**Created**: 2026-12-01

**Status**: Draft

**Input**: User description: "002 Basket. Why: a customer often wants more than one tea in one order. Today they list the teas in an email or on the phone. The checkout (003) needs a basket to take its teas from. What: a visitor puts teas in a basket, and sees what is in the basket. Not this: no checkout and no payment (003, 004), no account (the store has none), no sizes (009). From the idea: people put teas in a basket ← IDEA.md#L11. Picks for the open questions: a product that is out of stock cannot go in the basket; the visitor can change the amount and take a product out; teapots and cups go in the basket too; the basket shows a total, the sum of the items, with shipping in 003; the basket stays in the visitor's browser until the order is placed."

## User Scenarios & Testing *(mandatory)*

### User Story 1 - Put a product in the basket (Priority: P1)

A visitor looks at the store page and picks a tea. They press "Add to basket"
next to it. The store tells them at once that the tea is in the basket, and the
basket link at the top of the page shows how many items the basket holds. The
visitor goes on and adds more teas, the same way.

**Why this priority**: This is the core of the feature. Without it, a customer
still lists teas in an email or on the phone (IDEA.md#L11). The checkout (003)
takes its products from here.

**Independent Test**: Start the store with the sample products. Add two
different teas, and one of them a second time. Check that the basket link shows
3 items.

**Acceptance Scenarios**:

1. **Given** an empty basket and a tea "Sencha" in stock, **When** the visitor presses "Add to basket" on "Sencha", **Then** the store shows that "Sencha" is in the basket, and the basket link shows 1 item.
2. **Given** a basket with 1 "Sencha", **When** the visitor presses "Add to basket" on "Sencha" again, **Then** the basket holds one line "Sencha" with an amount of 2, not two lines, and the basket link shows 2 items.
3. **Given** a tea with a stock of 0, **When** the visitor looks at it on the store page, **Then** it shows "Out of stock" and has no "Add to basket" button.
4. **Given** a teapot in stock, **When** the visitor presses "Add to basket" on it, **Then** the teapot goes in the basket, the same as a tea.
5. **Given** the visitor added a product, **When** the store confirms it, **Then** the visitor stays on the store page, at the same place on the page.

---

### User Story 2 - See what is in the basket (Priority: P1)

The visitor opens the basket from the basket link, which is on every page. They
see each product in the basket: its photo, its name, its price for one, the
amount, and the line price. Under the lines, they see the total of the basket.
A note says that shipping comes at the checkout.

**Why this priority**: A basket the visitor cannot see is no help. The visitor
must check the order before the checkout (003). Stories 1 and 2 together are
the smallest useful slice.

**Independent Test**: Put 2 × "Sencha" at 189 Kč and 1 × a teapot at 1 290 Kč
in the basket. Open the basket. Check the two lines, their line prices
(378 Kč and 1 290 Kč), and the total 1 668 Kč.

**Acceptance Scenarios**:

1. **Given** a basket with 2 × "Sencha" at 189 Kč, **When** the visitor opens the basket, **Then** they see one line with the photo, "Sencha", "189 Kč", the amount 2, and the line price "378 Kč".
2. **Given** a basket with 2 × "Sencha" at 189 Kč and 1 teapot at 1 290 Kč, **When** the visitor opens the basket, **Then** the total shows "1 668 Kč".
3. **Given** a basket with products, **When** the visitor opens the basket, **Then** a note says that shipping is not in the total and comes at the checkout.
4. **Given** an empty basket, **When** the visitor opens the basket, **Then** they see "Your basket is empty" and a link back to the store page.
5. **Given** a visitor on a phone 360 px wide, **When** they open the basket, **Then** they read every line and the total without scrolling sideways.
6. **Given** the visitor is in the basket, **When** they press the link back to the store, **Then** they get to the store page, and the basket keeps its contents.

---

### User Story 3 - Change the amount, or take a product out (Priority: P2)

In the basket, the visitor makes the amount of a line bigger or smaller, or
takes the line out of the basket. The line price, the total, and the basket
link change at once.

**Why this priority**: Without it, one wrong click costs a new order. It builds
on story 2.

**Independent Test**: Put 1 × "Sencha" in the basket. Change the amount to 3,
then to 1, then take it out. After each step, check the line price, the total,
and the basket link.

**Acceptance Scenarios**:

1. **Given** a basket with 1 × "Sencha" at 189 Kč, **When** the visitor changes the amount to 3, **Then** the line price shows "567 Kč", the total changes the same way, and the basket link shows 3 items.
2. **Given** a basket with 3 × "Sencha", **When** the visitor changes the amount to 1, **Then** the line price shows "189 Kč".
3. **Given** a basket with "Sencha" and a teapot, **When** the visitor takes "Sencha" out, **Then** only the teapot line stays, and the total is the teapot price.
4. **Given** a basket with an amount of 1 on a line, **When** the visitor tries to make it smaller, **Then** the amount stays 1. Only "Remove" takes a line out.
5. **Given** a basket with one line, **When** the visitor takes it out, **Then** the basket shows "Your basket is empty".

---

### User Story 4 - The basket stays after the visitor leaves (Priority: P2)

The visitor closes the store, or the browser, and comes back later in the same
browser. The basket still holds the same products and amounts.

**Why this priority**: The store has no account (IDEA.md#L12). A visitor who
picks teas today and pays tomorrow must not pick them again.

**Independent Test**: Put 2 products in the basket. Close the browser. Open
the store again in the same browser. Check that the basket holds the same 2
products and amounts.

**Acceptance Scenarios**:

1. **Given** a basket with 2 × "Sencha", **When** the visitor closes the browser and opens the store again in the same browser, **Then** the basket holds 2 × "Sencha".
2. **Given** a basket with products, **When** the visitor opens the store in a second tab of the same browser, **Then** both tabs show the same basket after a reload.
3. **Given** a basket with products, **When** the visitor opens the store in a different browser or on a different device, **Then** that browser shows an empty basket.

---

### Edge Cases

- The visitor asks for more than the store has in stock (by "Add to basket" or by the amount): the amount stops at the stock on hand, and the store says "We do not have more of this in stock". It does not show the stock count.
- A product in the basket goes out of stock later: the line stays, shows "Out of stock", and does not count in the total. The visitor can take it out. The checkout (003) does not take it.
- The stock of a product in the basket drops below the amount in the basket: when the visitor opens the basket, the amount drops to the stock on hand, and the line says so.
- The price of a product in the basket changes later: the basket shows the price of now, not the price at the time the visitor added it.
- A product in the basket no longer exists in the store (for example, after the owners hide it in 007): the basket drops the line and tells the visitor which product it dropped.
- The visitor types an amount that is not a whole number of 1 or more (for example 0, -2, 1.5, or "abc"): the store does not take it, and the amount stays as it was. "Remove" is the only way to take a line out.
- The visitor uses the browser in private mode: the basket works, but it is gone when the private window closes.
- The browser does not let the store keep data: the basket still works while the page is open, and the store does not show a technical error.
- The store cannot read its products when the visitor opens the basket: the visitor sees the same plain message as on the store page (001, FR-016), and the basket contents stay in the browser for later.

## Requirements *(mandatory)*

### Functional Requirements

**Putting products in the basket**

- **FR-001**: Each product that is in stock MUST have an "Add to basket" button on the store page. ← IDEA.md#L11
- **FR-002**: Teas, teapots and cups MUST all go in the basket, the same way. ← IDEA.md#L3-L4
- **FR-003**: A product that is out of stock MUST NOT have an "Add to basket" button, and MUST NOT go in the basket.
- **FR-004**: "Add to basket" MUST add 1 of the product. If the product is already in the basket, the amount of its line MUST grow by 1. The basket MUST NOT hold two lines for one product.
- **FR-005**: After "Add to basket", the store MUST show the visitor that the product is in the basket, and MUST keep the visitor at the same place on the store page.
- **FR-006**: A tea in the basket MUST be one pack of 100 g for each 1 of amount, as on the store page (001, FR-006). A teapot or a cup is one item.

**Seeing the basket**

- **FR-007**: Every page of the store MUST show a link to the basket, with the number of items in the basket (the sum of all amounts).
- **FR-008**: The basket MUST show one line for each product in it, with the product's photo, name, price for one, amount, and line price (price × amount).
- **FR-009**: The basket MUST show a total: the sum of the line prices of all lines that are in stock.
- **FR-010**: The basket MUST say that the total has no shipping, and that shipping comes at the checkout (003).
- **FR-011**: All prices in the basket MUST use the same format as the store page (001, FR-007), for example "1 668 Kč".
- **FR-012**: The basket MUST show the price of now for each product, not the price at the time the visitor added it.
- **FR-013**: An empty basket MUST show "Your basket is empty", and a link to the store page.
- **FR-014**: The basket MUST have a link back to the store page.
- **FR-015**: The basket MUST work on a phone screen 360 px wide and on a desktop screen, with no sideways scrolling.
- **FR-016**: The basket MUST NOT offer a checkout, a payment, or a login. These come in 003, 004, and never (no account).

**Changing the basket**

- **FR-017**: The visitor MUST be able to change the amount of each line to any whole number from 1 up to the stock on hand.
- **FR-018**: The visitor MUST be able to take a line out of the basket with one action ("Remove").
- **FR-019**: After a change, the line price, the total, and the item count in the basket link MUST show the new values without a page reload by the visitor.
- **FR-020**: If the visitor asks for more than the stock on hand, the amount MUST stop at the stock on hand, and the store MUST say "We do not have more of this in stock". The store MUST NOT show the stock count (001, FR-011).
- **FR-021**: The store MUST NOT take an amount that is not a whole number of 1 or more. The amount MUST stay as it was.

**Keeping the basket**

- **FR-022**: The basket MUST stay in the visitor's browser when the visitor leaves the store, closes the browser, and comes back in the same browser. ← IDEA.md#L12
- **FR-023**: The basket MUST NOT need an account, a name, or an email. ← IDEA.md#L12
- **FR-024**: The basket MUST stay until the visitor empties it, or until the order is placed. Emptying it after the order is part of the checkout (003).
- **FR-025**: The store MUST NOT keep baskets for the owners to see. A basket is the visitor's, and only in their browser.

**When the store changes under the basket**

- **FR-026**: When a product in the basket is out of stock, its line MUST show "Out of stock", MUST NOT count in the total, and MUST keep its "Remove" action.
- **FR-027**: When the stock of a product drops below its amount in the basket, the basket MUST lower the amount to the stock on hand, and MUST tell the visitor on that line.
- **FR-028**: When a product in the basket no longer exists in the store, the basket MUST drop its line and MUST tell the visitor the name of the product it dropped.
- **FR-029**: If the browser does not let the store keep the basket, the basket MUST still work while the page is open, with no technical error text.

### Key Entities

- **Basket**: the products one visitor picked, in one browser. It has a list of lines. It has no owner name and no account. It lives only in the visitor's browser.
- **Basket line**: one product in the basket and its amount (a whole number, 1 or more). The line takes its name, photo, price, and stock from the product in the store each time the basket shows, not from the time of "Add to basket".
- **Product**: from 001. A tea, a teapot, or a cup, with a name, a group, a photo, a price, and a stock.

## Success Criteria *(mandatory)*

### Measurable Outcomes

- **SC-001**: A first-time visitor puts 3 different teas in the basket and opens the basket in under 1 minute, with no help.
- **SC-002**: A visitor fixes a wrong amount, or takes out a wrong product, in under 10 seconds from the open basket.
- **SC-003**: For every basket in the test set, the total in the basket equals the sum of price × amount of the in-stock lines, to the koruna.
- **SC-004**: 100% of out-of-stock products have no "Add to basket" button, and no test can put one in the basket.
- **SC-005**: After the visitor closes and opens the same browser, 100% of the lines and amounts in the basket are the same as before.
- **SC-006**: After "Add to basket", a change of amount, or "Remove", the basket link and the total show the new values in under 1 second.
- **SC-007**: On a phone screen 360 px wide, every basket line and the total read in full, with no sideways scrolling.

## Assumptions

**Picks from the open questions in the feature note.** These are defaults. Change them with `/speckit-clarify`.

- A product that is out of stock cannot go in the basket, because the shop cannot ship it.
- The visitor can change the amount of a line, and can take a line out, because without them a wrong click costs a new order.
- Teapots and cups go in the basket too, because Kettlebird sells them (IDEA.md#L3-L4).
- The basket shows a total: the sum of the items. Shipping comes in 003.
- The basket stays in the visitor's browser until the order is placed.

**Other defaults, not in the note.**

- The amount in the basket can grow only up to the stock on hand. The store says so in words, without the stock count, so 001 FR-011 still holds.
- The basket shows the price of now. A price that changes between "Add to basket" and the checkout shows the new price. The checkout (003) charges the price it shows.
- A line that goes out of stock after "Add to basket" stays, marked, so the visitor sees what changed. It is not in the total.
- "Add to basket" keeps the visitor on the store page. Most visitors pick more than one product (the "Why" of this feature).
- The basket has its own page. The basket link is on every page, also on the basket page.
- There is no top limit on the number of lines in a basket, other than the number of products in the store (under 100, from 001).
- A basket in one browser does not show in another browser or on another device, because there is no account.
- The basket keeps no data on the owners' side, so it adds nothing to the store data backup (001, FR-020).

**Changes to 001.**

- 001 FR-017 says the store page offers no basket and no buy button. This spec replaces that part of FR-017: the store page now has "Add to basket" and the basket link. FR-017 still holds for checkout, payment, and login.

**Out of scope.**

- Checkout, the customer's name and address, shipping cost, and the order email: 003.
- Payment: 004.
- Emptying the basket after the order: 003.
- Sizes (50 g, 100 g, 250 g): 009. Until then, a tea is one pack of 100 g.
- An account, a saved basket across devices, or a wish list.
- Discounts and vouchers.
- A hold on stock. A product in the basket is not kept aside for the visitor. The stock check that counts is at the checkout (003).
