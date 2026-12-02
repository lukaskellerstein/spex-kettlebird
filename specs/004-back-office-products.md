# 004 Back office products

Epic: kb-73m

## Why
The two owners add and change products themselves, and nobody else can get in.

## What
- On first setup, the owners set the passwords of two owner accounts, using a one-time setup code from the server configuration. Setup closes once both exist.
- Owners sign in and out; every back office page and API route needs a signed-in owner.
- Owners add a product and change its name, kind, text, price, stock and photo.
- Owners hide a product and show it again.
- Until spec 006, a tea's price and stock in the back office are those of its 100 g size; the other sizes of a new tea have no price.

## Not this
- Orders: 005.
- Price and stock per size: 006.
- Resetting a forgotten password, more than two accounts, roles: no spec.
- Deleting products: hiding replaces it.

## Acceptance
- A1 First setup needs the setup code, creates exactly two owner accounts with passwords the owners choose, and is closed afterwards
- A2 Without sign-in, every back office route refuses; after sign-out it refuses again
- A3 Passwords are stored only as salted hashes, and no default password or setup code is in the repo
- A4 An owner can add a product and change its name, kind, text, price and stock, and the store shows the change
- A5 An owner can upload a photo; only image files within a size limit are accepted, and the photo survives a restart
- A6 A hidden product leaves the store and cannot be ordered, and can be shown again

## Your words
> Build the whole Kettlebird store described in IDEA.md.

IDEA.md lines 15-17.

> Back office sign-in: two owner accounts; the owners set their passwords on the first setup.

## Decisions
- D1 2026-12-02 Two owner accounts, passwords set on first setup (answer: "two owner accounts; the owners set their passwords on the first setup.")
- D2 2026-12-02 Setup asks for a one-time code from the server configuration, so a stranger cannot claim the accounts first (my pick, ok)
- D3 2026-12-02 The setup code is the variable KETTLEBIRD_SETUP_CODE; both accounts are created in one step; passwords have at least 10 characters; a sign-in lasts 12 hours (build)
- D4 2026-12-02 Photos are JPEG, PNG or WebP up to 5 MB, judged by the first bytes of the file (build)
- D5 2026-12-02 Saving a product leaves its stock alone unless the owner changed the number (build)

## Changes
