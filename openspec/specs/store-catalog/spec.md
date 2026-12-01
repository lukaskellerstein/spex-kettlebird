# store-catalog Specification

## Purpose

The public catalog page of the Kettlebird store. It shows a visitor what the
store sells, grouped by kind, with a photo, a short text, a price and the stock
status of each product.

## Requirements

### Requirement: Catalog page at the store address
The store SHALL show the catalog page at the root address `/` to any visitor,
with no login and no account. The page SHALL show the store name "Kettlebird"
as its main heading and as the page title.

#### Scenario: Visitor opens the store
- **WHEN** a visitor opens `/`
- **THEN** the response is an HTML page with status 200
- **AND** the main heading and the page title contain "Kettlebird"
- **AND** the page lists the products from the store data

### Requirement: Products grouped by kind in a fixed order
The catalog SHALL show each product in exactly one group, by its kind. The
groups SHALL appear in this order: "Green tea", "Black tea", "Oolong tea",
"Herbal tea", "Teapots and cups". Each group SHALL have a heading with its
name.

#### Scenario: All five groups have products
- **GIVEN** the store data has at least one product of each kind
- **WHEN** a visitor opens `/`
- **THEN** the group headings appear in the order "Green tea", "Black tea", "Oolong tea", "Herbal tea", "Teapots and cups"

#### Scenario: A product shows only under its own group
- **GIVEN** the product "Sencha" has the kind green
- **WHEN** a visitor opens `/`
- **THEN** "Sencha" shows under "Green tea"
- **AND** "Sencha" shows under no other group

### Requirement: Empty groups are not shown
The catalog SHALL leave out a group that has no products. The other groups
SHALL keep their order.

#### Scenario: No oolong products
- **GIVEN** the store data has no product of the kind oolong
- **WHEN** a visitor opens `/`
- **THEN** the page has no "Oolong tea" heading
- **AND** "Herbal tea" follows "Black tea"

#### Scenario: No products at all
- **GIVEN** the store data has no products
- **WHEN** a visitor opens `/`
- **THEN** the page shows the text "No products yet." and no group headings

### Requirement: Product order inside a group
Inside a group, the catalog SHALL sort the products by name, from A to Z,
with no difference between capital and small letters.

#### Scenario: Two teas in one group
- **GIVEN** the green products "sencha" and "Gyokuro"
- **WHEN** a visitor opens `/`
- **THEN** "Gyokuro" shows before "sencha" under "Green tea"

### Requirement: What each product shows
Each product on the catalog SHALL show its photo, its name, its short text,
its price and its stock status.

#### Scenario: A product card
- **GIVEN** the product "Sencha" with a photo, the text "A fresh, grassy green tea from Japan.", the price 189 Kč and a stock of 12
- **WHEN** a visitor opens `/`
- **THEN** the "Sencha" product shows the photo, the name "Sencha", that text, the price, and "In stock"

### Requirement: Product photo
Each product photo SHALL have the product name as its text alternative. A
product with no photo SHALL show a neutral placeholder image, with the product
name as its text alternative.

#### Scenario: Product with a photo
- **GIVEN** the product "Sencha" has a photo
- **WHEN** a visitor opens `/`
- **THEN** the page shows that photo with the text alternative "Sencha"
- **AND** the photo address answers with status 200 and an image content type

#### Scenario: Product with no photo
- **GIVEN** the product "Clay teapot" has no photo
- **WHEN** a visitor opens `/`
- **THEN** the product shows the placeholder image with the text alternative "Clay teapot"

### Requirement: Price in Czech crowns
The catalog SHALL show every price in Czech crowns (CZK), in whole crowns, in
the Czech format: the number, a space, and "Kč". A number of 1000 or more SHALL
have a space between the thousands. These spaces SHALL be no-break spaces, so
a price never breaks over two lines. A price SHALL show exactly, with no
rounding.

#### Scenario: Price under 1000 crowns
- **GIVEN** the product "Sencha" has the price 189 Kč
- **WHEN** a visitor opens `/`
- **THEN** the price of "Sencha" shows as "189 Kč", with a no-break space before "Kč"

#### Scenario: Price of 1000 crowns or more
- **GIVEN** the product "Clay teapot" has the price 1290 Kč
- **WHEN** a visitor opens `/`
- **THEN** the price of "Clay teapot" shows as "1 290 Kč", with no-break spaces
- **AND** the price shows on one line

### Requirement: Stock status
A product with a stock of 1 or more SHALL show "In stock". A product with a
stock of 0 SHALL stay on the page, in its usual place in its group, and SHALL
show "Out of stock". The catalog SHALL NOT show the stock number. The status
SHALL be readable as text, not by color alone.

#### Scenario: Product in stock
- **GIVEN** the product "Sencha" has a stock of 12
- **WHEN** a visitor opens `/`
- **THEN** "Sencha" shows "In stock"
- **AND** the number 12 does not show as a stock count

#### Scenario: Product out of stock
- **GIVEN** the green products "Gyokuro" with a stock of 0 and "Sencha" with a stock of 5
- **WHEN** a visitor opens `/`
- **THEN** "Gyokuro" shows "Out of stock"
- **AND** "Gyokuro" still shows before "Sencha" under "Green tea"

### Requirement: Catalog shows the current data
The catalog SHALL read the store data on each page load, so a change to the
data shows on the next load, with no restart of the store.

#### Scenario: Stock changes while the store runs
- **GIVEN** the store runs and "Sencha" shows "In stock"
- **WHEN** the stock of "Sencha" changes to 0 in the store data
- **AND** the visitor loads `/` again
- **THEN** "Sencha" shows "Out of stock"

### Requirement: Product text shows as plain text
The catalog SHALL show product names and texts as plain text. Markup in them
SHALL show as written and SHALL NOT change the page or run code.

#### Scenario: Text with markup
- **GIVEN** the product text is `<b>Bold</b> <script>alert(1)</script>`
- **WHEN** a visitor opens `/`
- **THEN** the page shows that text as written, with the angle brackets
- **AND** no script from the text runs

### Requirement: Catalog works on a phone
The catalog page SHALL be usable on a screen 360 CSS pixels wide, with no
sideways scrolling. Every product SHALL show all its parts at that width.

#### Scenario: Narrow screen
- **GIVEN** a browser window 360 CSS pixels wide
- **WHEN** a visitor opens `/`
- **THEN** the page is not wider than the window
- **AND** each product shows its photo, name, text, price and stock status

### Requirement: Catalog works with no internet connection
The catalog page SHALL load every part it needs, such as styles, photos and
the placeholder image, from the store app itself. It SHALL NOT load anything
from another host.

#### Scenario: Offline computer
- **GIVEN** the store runs on a computer with no internet connection
- **WHEN** a visitor on that computer opens `/`
- **THEN** the page shows with its styles and all product photos
- **AND** the browser made no request to another host

### Requirement: Unknown address
The store SHALL answer an unknown address with status 404 and a short page
that links back to the catalog.

#### Scenario: Wrong address
- **WHEN** a visitor opens `/no-such-page`
- **THEN** the response has status 404
- **AND** the page has a link to `/`
