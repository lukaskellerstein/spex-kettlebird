# Feature Specification: Kettlebird Online Store

**Feature Branch**: `001-kettlebird-store`

**Created**: 2026-12-02

**Status**: Draft

**Input**: User description: "Build the whole Kettlebird store described in IDEA.md."

## Clarifications

### Session 2026-12-02

- Q: When two customers compete for the last unit, what happens to the late order? → A: Items are held for about 15 minutes once a customer starts paying; if a payment still lands on stock that is gone, it is automatically refunded and the customer is told.
- Q: Are prices tax-inclusive or is tax added at checkout? → A: Prices include tax; the checkout total is item prices plus shipping, with no separate tax line.
- Q: How do owners sign in to the back office? → A: Email and password, with a "forgot password" reset sent to the owner's email.
- Q: How does an owner learn of a new paid order? → A: Each paid order sends an email to both owners with a link to the order.
- Q: Do past orders keep a product's name and price as at purchase? → A: Yes; past orders keep the name and price as at purchase, whatever changes later.

## User Scenarios & Testing *(mandatory)*

### User Story 1 - Browse the teas (Priority: P1)

A visitor opens the store and sees the products grouped by kind: green, black, oolong and herbal teas, plus teapots and cups. Each product shows a photo, a short text, a price, and whether it is in stock. The visitor can open a product to read more.

**Why this priority**: Without a catalogue there is nothing to sell. It is also the first thing that replaces the notebook and the phone calls.

**Independent Test**: Load the store with a few products in each kind; a visitor can find every visible product under its kind and see photo, text, price and stock status.

**Acceptance Scenarios**:

1. **Given** products exist in several kinds, **When** a visitor opens the store, **Then** products are shown grouped by kind, each with photo, short text, price and in-stock/out-of-stock status.
2. **Given** a product is hidden by the owners, **When** a visitor browses or opens its address directly, **Then** the product is not listed and cannot be viewed or bought.
3. **Given** a product has no stock left, **When** a visitor views it, **Then** it is shown as out of stock and cannot be added to the basket.

---

### User Story 2 - Fill a basket and pay (Priority: P1)

A visitor adds products to a basket, changes quantities or removes items, and checks out without creating an account. They give a name, a delivery address and an email, see the full total (products plus shipping), pay online, and see a confirmation. They also receive an email confirming the order.

**Why this priority**: This is the core business value: taking paid orders online.

**Independent Test**: As a visitor, add two products, check out with name, address and email, pay with a test payment, and verify the confirmation page, the confirmation email and the recorded order.

**Acceptance Scenarios**:

1. **Given** a basket with items, **When** the visitor enters name, address and email and pays successfully, **Then** an order is recorded as paid, stock is reduced, a confirmation is shown and a confirmation email is sent.
2. **Given** the visitor enters an incomplete or invalid name, address or email, **When** they try to continue, **Then** they see a clear message saying what to fix and no payment is taken.
3. **Given** the payment fails or is cancelled, **When** the visitor returns to the store, **Then** no paid order exists, the basket is kept, and they can try again.
4. **Given** a delivery address outside the country, **When** the visitor tries to check out, **Then** they are told the shop ships only inside the country and cannot pay.
5. **Given** a product's stock falls below the basket quantity before payment, **When** the visitor checks out, **Then** they are told and must adjust the basket; the shop never accepts more units than are in stock.
6. **Given** the visitor refreshes or submits the payment twice, **When** it completes, **Then** only one order is recorded.

---

### User Story 3 - Owners sign in and manage products (Priority: P2)

One of the two owners signs in to a private back office. They add a tea, change its text, photo, price and stock, and hide a product they have stopped selling (and show it again later).

**Why this priority**: The store needs content to sell and the owners must keep it current without a developer. It is P2 only because the catalogue can be seeded for a first test.

**Independent Test**: Sign in as an owner, add a product, edit price and stock, hide it, and verify each change on the public store.

**Acceptance Scenarios**:

1. **Given** an owner is signed in, **When** they add a product with kind, name, text, photo, price and stock, **Then** it appears in the store under its kind.
2. **Given** an existing product, **When** an owner changes its text, price or stock, **Then** the store shows the new values.
3. **Given** an existing product, **When** an owner hides it, **Then** it disappears from the store; when they show it again it returns.
4. **Given** a person who is not one of the owners, **When** they try to open the back office or any of its actions, **Then** they are refused and nothing is revealed.

---

### User Story 4 - Owners see and ship orders (Priority: P2)

An owner opens the back office, sees new orders with what was ordered, the customer's name, address and email, and the total. After sending the parcel they mark the order as shipped.

**Why this priority**: It replaces the notebook, closing the loop from payment to fulfilment.

**Independent Test**: Place a paid order, sign in as an owner, find it under new orders, mark it shipped, and see it move out of new orders.

**Acceptance Scenarios**:

1. **Given** a customer has paid, **When** an owner opens the order list, **Then** the order appears as new with items, quantities, totals and delivery details.
2. **Given** a new order, **When** an owner marks it as shipped, **Then** its status changes to shipped and it no longer appears among new orders.
3. **Given** unpaid or abandoned checkouts, **When** an owner views orders, **Then** those are not listed as new orders to ship.

---

### Edge Cases

- Two customers try to buy the last unit at the same time: the first to start paying holds the unit for about 15 minutes; the other is told it is out of stock. If the hold lapses and the unit is taken, a late payment is automatically refunded in full and the customer is told by email and on screen.
- A product is hidden or sold out while sitting in someone's basket: the customer is told at checkout and the item cannot be bought.
- The confirmation email fails to send: the order stays valid and visible to the owners, and the failure is visible to them.
- Payment succeeds but the customer closes the browser before returning: the order is still recorded as paid.
- A product price changes while it is in a basket: the customer sees the current price before paying and pays exactly the total shown.
- An empty basket cannot be checked out.
- Owners enter a negative price or stock, or leave required fields empty: the change is refused with a clear message.
- A wrong sign-in attempt, repeated: access stays refused.

## Requirements *(mandatory)*

### Functional Requirements

**Storefront**

- **FR-001**: The store MUST list visible products grouped by kind: green tea, black tea, oolong tea, herbal tea, teapots and cups.
- **FR-002**: Each product MUST show a photo, a short text, a price and whether it is in stock.
- **FR-003**: Hidden products MUST NOT be listed, viewable or purchasable by visitors.
- **FR-004**: Out-of-stock products MUST NOT be addable to a basket.

**Basket and checkout**

- **FR-005**: Visitors MUST be able to add products to a basket, change quantities and remove items, without an account.
- **FR-006**: Checkout MUST collect only a name, a delivery address and an email address, and MUST validate them.
- **FR-007**: The store MUST accept delivery addresses inside the country only and MUST refuse others with a clear message before payment.
- **FR-008**: All displayed prices MUST include sales tax. Before paying, the customer MUST see the item total, the shipping charge and the final total (item prices plus shipping, with no separate tax line), and MUST be charged exactly that total.
- **FR-009**: Payment MUST be taken online through a third-party payment provider; the store MUST NOT receive or store card details.
- **FR-010**: An order MUST be marked paid only after the payment provider confirms payment, and MUST be recorded exactly once per payment.
- **FR-011**: The store MUST never accept an order for more units than are in stock, including under simultaneous purchases; stock MUST be reduced when an order is paid.
- **FR-011a**: When a customer starts paying, the store MUST hold the basket's items for about 15 minutes so others cannot buy them; an abandoned or expired hold MUST release the items automatically. If a payment nevertheless completes for stock that is no longer available, the store MUST automatically refund it in full, record no paid order, and tell the customer.
- **FR-012**: After a paid order, the customer MUST see a confirmation and receive an email confirming the order, with items, quantities, totals and delivery address.
- **FR-013**: A failed or cancelled payment MUST NOT create a paid order and MUST keep the basket.

**Back office**

- **FR-014**: The back office MUST be accessible only to the two owners after signing in; every page and action MUST require sign-in.
- **FR-015**: Owners MUST be able to add a product (kind, name, short text, photo, price, stock) and edit its text, photo, price and stock.
- **FR-016**: Owners MUST be able to hide a product and show it again, without deleting or altering its past orders, which keep the product name and price as at purchase.
- **FR-017**: Owners MUST be able to see new orders with items, quantities, totals, customer name, address and email, and mark an order as shipped.
- **FR-017a**: For each paid order, the store MUST email both owners a notice with a link to the order in the back office.
- **FR-018**: Owners MUST be able to set the shipping charge themselves, without a developer.
- **FR-019**: Owners MUST sign in with an email address and password. An owner who forgets their password MUST be able to reset it themselves through a reset link sent to their email, and the owners MUST be able to change the owner email addresses and passwords without a developer.

**Operation and data**

- **FR-020**: Customer personal data MUST be limited to name, address and email, and MUST be used only to fulfil and confirm orders.
- **FR-021**: The store MUST be documented so that two non-developers can run it: starting it, backing up and restoring its data, and recovering access.
- **FR-022**: Money amounts MUST be calculated exactly, with no rounding differences between what is shown, charged and recorded.

### Key Entities *(include if feature involves data)*

- **Product**: A thing for sale. Has a kind (green, black, oolong, herbal, teapot, cup), name, short text, photo, price, stock count, and a visible/hidden state.
- **Basket**: A visitor's temporary selection of products with quantities; belongs to no account.
- **Order**: A purchase by one customer. Has customer name, delivery address, email, a snapshot of items with quantities and unit prices, shipping charge, total, payment status, and status (new, shipped) with timestamps.
- **Order Line**: One product, quantity, product name and unit price as at the time of the order; later edits, price changes or hiding of the product never alter it.
- **Owner**: One of the two people allowed into the back office, with sign-in credentials.
- **Shop Settings**: Values the owners control, such as the shipping charge.

## Success Criteria *(mandatory)*

### Measurable Outcomes

- **SC-001**: A first-time visitor can find a tea and complete a paid order in under 5 minutes.
- **SC-002**: 100% of paid orders appear in the back office and trigger a confirmation email to the customer, within 2 minutes of payment.
- **SC-003**: The shop never sells more units of a product than are in stock: in a test of simultaneous purchases of the last unit, exactly one succeeds.
- **SC-004**: An owner can add a new tea with photo, price and stock in under 5 minutes, and hide a tea in under 1 minute, with no developer help.
- **SC-005**: An owner can find a new order and mark it shipped in under 1 minute.
- **SC-006**: No back-office page or action is reachable without signing in as an owner (0 exceptions in an access test).
- **SC-007**: Using only the documentation, a non-developer can restore the store from a backup in under 1 hour.
- **SC-008**: The store is usable on a phone and a desktop screen for the whole customer journey from browsing to confirmation.
- **SC-009**: Within one month of launch, the owners take orders through the store instead of by email, phone and notebook.

## Assumptions

- **Scope**: Covers the storefront, checkout, and back office from IDEA.md. The "Later: sizes" part (50 g, 100 g, 250 g with own price and stock) is out of scope and will be a separate feature; the product model should not block adding it later.
- **Single country**: The country is the owners' home country; shipping is only inside it. One currency is used.
- **Shipping charge**: The owners do not know what to charge, so the charge is a single flat amount per order, set by the owners in the back office (FR-018), with a sensible starting value to be agreed before launch. Tiered or free-shipping rules are out of scope.
- **Payment**: Customers pay by card (and similar methods the provider offers) via a hosted payment page of a third-party provider; the choice of provider is made during planning.
- **Owners**: Exactly two people sign in, each with their own credentials; there are no other staff roles.
- **Orders**: Shipped is the only status after new; customer-requested cancellations and refunds are handled by the owners with the payment provider outside the store for now (the only automatic refund is the out-of-stock case in FR-011a). No order tracking for customers.
- **Content**: Owners provide product photos and text; one photo per product.
- **Email**: Emails sent are the customer's order confirmation, the owners' new-order notice, owner password resets, and the out-of-stock refund notice; shipping notification emails are out of scope.
- **Language**: The store is in a single language, chosen by the owners.
- **Legal pages**: Required legal and privacy notices are supplied by the owners and shown in the store.
