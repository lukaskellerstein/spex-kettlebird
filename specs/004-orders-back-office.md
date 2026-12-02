# 004 Orders back office

Epic: kb-0bj

## Why
The two owners need to see new orders and mark them shipped, and nobody else may get in.

## What
- Two owner accounts. Each owner sets their password on the first setup.
- A signed-in owner sees the new orders, their details, and marks an order as shipped.

## Not this
- Adding and editing products: 005.
- More accounts, roles or a sign-up page: not built, there are two owners.
- Refunds and cancelling orders: not built, IDEA.md does not ask for them.
- Email to the owners about new orders: not asked for.

## Acceptance
- A1 The settings name two owner emails and a secret setup code; on first setup each owner uses the code to set their own password, once.
- A2 No other account can be created, there is no sign-up page, and setup is refused with a wrong or missing code.
- A3 An owner signs in with email and password and signs out; passwords are stored only as hashes.
- A4 Every back office page and API call is refused without a signed-in owner.
- A5 A forgotten password is reset by a command run on the server.
- A6 The new orders list shows paid orders not yet shipped, and no unpaid ones.
- A7 An order shows the customer's name, address and email, its lines, shipping and total.
- A8 Marking a paid order as shipped records the time and removes it from the new orders.
- A9 The README says how to set up the accounts, handle orders and back up the data.

## Your words
> IDEA.md, lines 16-17.
>
> "Back office sign-in: two owner accounts; the owners set their passwords on the first setup."

## Decisions
- D1 2026-12-02 Two owner accounts; the owners set their passwords on the first setup (answer 8)
- D2 2026-12-02 Emails and a secret setup code come from the settings, so a stranger cannot claim an account (my pick, ok)
- D3 2026-12-02 A forgotten password is reset by command (my pick, ok)
- D4 2026-12-02 The back office is our own few plain pages in the React UI (my pick, ok)
- D5 2026-12-02 Settings: `KETTLEBIRD_OWNER_EMAILS` (two different emails, comma between; case does not matter) and `KETTLEBIRD_SETUP_CODE`. With none set the back office is closed; any other number of emails stops the start (build)
- D6 2026-12-02 Passwords have 12 to 200 characters and are kept as salted scrypt hashes (build)
- D7 2026-12-02 A sign-in lasts 12 hours, in an HttpOnly, SameSite=Strict cookie; the database keeps only its hash. An email taken out of the settings loses access (build)
- D8 2026-12-02 The reset command asks for the new password twice, changes only an existing account and ends its sign-ins (build)
- D9 2026-12-02 The back office is at `/office`; the new orders are listed longest waiting first; only paid and shipped orders can be opened; shipped cannot be undone (build)

## Changes
- 2026-12-02 The second half of D5 no longer holds: without both settings the store does not start (007 A3)
