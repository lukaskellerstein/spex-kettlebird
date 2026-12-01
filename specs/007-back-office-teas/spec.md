---
depends_on: [001-store-catalog, 006-back-office-sign-in]
source: ["IDEA.md#what-we-want"]
---
# 007 Back office teas

> A note: /spex:plan writes the full spec when the turn of this spec comes. Until then it holds the boundary and what you gave, nothing more.

## Why

- The owners change their teas, prices and stock often.
- With no developer, they must do it themselves.
- Without it, the store (001) shows only the teas the repo starts with.

## What

- The owners add a tea.
- They change its text, its price and its stock.
- They hide a tea they stopped selling, and the store no longer shows it.

## Not this

- No sizes: 010.
- No delete: your text says hide.
- No orders: 008.

## From your idea

- We add a tea ← IDEA.md#L15
- change its text, its price and its stock ← IDEA.md#L15-L16
- we hide a tea that we stopped selling ← IDEA.md#L16
- Each tea has a photo, a short text and a price ← IDEA.md#L10

## Open questions

- 🟧 medium · Does adding a tea include its photo and its kind (Green, Black, Oolong, Herbal)? Pick: yes, both, because the store shows a photo and groups the teas by kind (L9-L10).
- 🟧 medium · Do the owners add and change teapots and cups the same way? Pick: yes, on the same screen, because you sell them (L3-L4).
- 🟨 small · Can a hidden tea come back? Pick: yes, with one switch, because a seasonal tea comes back.
- 🟨 small · What happens to a hidden tea that is already in a basket? Pick: the checkout refuses it, with a short message.
- 🟨 small · How does a photo name that the owners give reach the page? Pick: URL-encoded in the img src, because src/page.ts:40 only HTML-escapes it (the deferred finding 001-1/F3); the /photos/ route takes only `^[a-z0-9-]+\.svg$` (001 tasks.yaml D6), so a new name either fits that pattern or the route changes with it ← 001-store-catalog review
- 🟨 small · Where does a photo the owners add live? Pick: in the data file, with its content type, because all store data is that one file and a copy of it is the full backup (001 Success, 001 contracts/start.md Stop); the 10 seed photos are SVG files in public/photos, inside git, sent as image/svg+xml (001 tasks.yaml D4, D6) ← 001-store-catalog plan
- 🟨 small · Which kinds can the owners pick? Pick: the 5 groups of 001, Green, Black, Oolong, Herbal and Teapots and cups, because the products table refuses any other (001 D3; the CHECK on group_name, 001 tasks.yaml E3) ← 001-store-catalog plan
- 🟨 small · The basket leaves out each line whose id listProducts() does not return, and answers 400 to an add of it (002 tasks.yaml D13, D14); if hiding takes a tea out of listProducts(), the basket drops it with no word and the pick of line 39 never runs. Pick: the basket reads a hidden tea as "Out of stock", so the checkout can refuse it ← 002-basket
