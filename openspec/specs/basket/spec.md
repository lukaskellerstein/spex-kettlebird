# basket Specification

## Purpose

The basket of the Kettlebird store. A visitor collects products in it before
an order, sees what is in it and what it costs, and changes it. It needs no
account, and it lives only in the visitor's browser.

## Requirements

### Requirement: Add to basket from the catalog
On the catalog, each product with a stock of 1 or more SHALL have an "Add to
basket" button. Each click SHALL add one of that product to the basket. After
the click, the visitor SHALL be back on the catalog, at the same product. Teas,
teapots and cups SHALL all go in the basket in the same way.

#### Scenario: Add a tea
- **GIVEN** an empty basket and the product "sencha" with a stock of 5
- **WHEN** the visitor clicks "Add to basket" on "sencha"
- **THEN** the basket holds 1 "sencha"
- **AND** the visitor sees the catalog at the "sencha" product

#### Scenario: Add the same tea again
- **GIVEN** a basket with 1 "sencha" and a stock of 5
- **WHEN** the visitor clicks "Add to basket" on "sencha"
- **THEN** the basket holds 2 "sencha" in one line

#### Scenario: Add a teapot
- **GIVEN** the product "Clay teapot" of the kind teaware, with a stock of 2
- **WHEN** the visitor clicks "Add to basket" on "Clay teapot"
- **THEN** the basket holds 1 "Clay teapot"

### Requirement: Out of stock products stay out of the basket
A product with a stock of 0 SHALL have no "Add to basket" button. A request to
add a product with a stock of 0 SHALL NOT change the basket. The visitor SHALL
be back on the catalog, where the product shows "Out of stock".

#### Scenario: No button on an out of stock product
- **GIVEN** the product "Gyokuro" has a stock of 0
- **WHEN** a visitor opens `/`
- **THEN** "Gyokuro" shows "Out of stock" and has no "Add to basket" button

#### Scenario: The product sells out after the page loaded
- **GIVEN** the visitor sees "sencha" with an "Add to basket" button
- **AND** the stock of "sencha" then changes to 0
- **WHEN** the visitor clicks "Add to basket" on "sencha"
- **THEN** the basket does not change
- **AND** the visitor sees the catalog, where "sencha" shows "Out of stock"

### Requirement: Basket amount on the catalog
A product that is in the basket SHALL show its amount in the basket on the
catalog, for example "In your basket: 2". When the basket holds all the stock
of a product, the product SHALL show "That is all we have." in place of the
"Add to basket" button. The catalog SHALL still not show the stock number.

#### Scenario: Product in the basket
- **GIVEN** a basket with 2 "sencha" and a stock of 5
- **WHEN** the visitor opens `/`
- **THEN** "sencha" shows "In your basket: 2" and an "Add to basket" button

#### Scenario: All the stock is in the basket
- **GIVEN** a basket with 2 "Clay teapot" and a stock of 2
- **WHEN** the visitor opens `/`
- **THEN** "Clay teapot" shows "In your basket: 2" and "That is all we have."
- **AND** "Clay teapot" has no "Add to basket" button

#### Scenario: Add when the basket already holds all the stock
- **GIVEN** a basket with 2 "Clay teapot" and a stock of 2
- **WHEN** a request adds one more "Clay teapot"
- **THEN** the basket still holds 2 "Clay teapot"

### Requirement: Basket link in the header
The catalog page and the basket page SHALL have a link "Basket" to `/basket`
in the page header. The link SHALL show the number of items in the basket:
the sum of the amounts of all lines.

#### Scenario: Empty basket
- **GIVEN** an empty basket
- **WHEN** a visitor opens `/`
- **THEN** the header has the link "Basket (0)" to `/basket`

#### Scenario: Basket with items
- **GIVEN** a basket with 2 "sencha" and 1 "Clay teapot"
- **WHEN** the visitor opens `/`
- **THEN** the header has the link "Basket (3)"

### Requirement: Basket page lists the products
The basket page at `/basket` SHALL list each product in the basket, in the
order in which it first went in. Each line SHALL show the product name, its
price for one, the amount, and the line price: the price for one times the
amount. Names SHALL show as plain text.

#### Scenario: Basket with two products
- **GIVEN** a basket where the visitor added 2 "sencha" (189 Kč) and then 1 "Clay teapot" (1 290 Kč)
- **WHEN** the visitor opens `/basket`
- **THEN** the first line shows "sencha", "189 Kč", the amount 2 and "378 Kč"
- **AND** the second line shows "Clay teapot", "1 290 Kč", the amount 1 and "1 290 Kč"

#### Scenario: Product name with markup
- **GIVEN** a basket with a product named `<b>Bold</b>`
- **WHEN** the visitor opens `/basket`
- **THEN** the line shows the name as written, with the angle brackets

### Requirement: Basket total
The basket page SHALL show the total: the sum of all line prices, in the same
Czech format as the catalog prices. It SHALL say that the total does not
include shipping.

#### Scenario: Total of two lines
- **GIVEN** a basket with 2 "sencha" at 189 Kč and 1 "Clay teapot" at 1 290 Kč
- **WHEN** the visitor opens `/basket`
- **THEN** the total shows "1 668 Kč", with no-break spaces
- **AND** the page says "Shipping is not included."

### Requirement: Empty basket page
When the basket is empty, the basket page SHALL show "Your basket is empty."
and a link to the catalog. It SHALL show no lines and no total.

#### Scenario: Visitor opens an empty basket
- **GIVEN** an empty basket
- **WHEN** the visitor opens `/basket`
- **THEN** the page shows "Your basket is empty." and a link to `/`
- **AND** the page shows no total

### Requirement: Change the amount
On the basket page, the visitor SHALL be able to set the amount of each line
to a new whole number. The amount 0 SHALL take the product out of the basket.
After the change, the visitor SHALL see the basket page with the new amount,
line price and total.

#### Scenario: More of a tea
- **GIVEN** a basket with 1 "sencha" and a stock of 5
- **WHEN** the visitor sets the amount of "sencha" to 3 and clicks "Update"
- **THEN** the basket page shows "sencha" with the amount 3 and the line price "567 Kč"

#### Scenario: Amount 0
- **GIVEN** a basket with 1 "sencha" and 1 "Assam"
- **WHEN** the visitor sets the amount of "sencha" to 0 and clicks "Update"
- **THEN** the basket page shows only "Assam"

### Requirement: Take a product out
Each line on the basket page SHALL have a "Remove" button. It SHALL take that
product out of the basket and keep the other lines as they are.

#### Scenario: Remove one of two products
- **GIVEN** a basket with 2 "sencha" and 1 "Assam"
- **WHEN** the visitor clicks "Remove" on "sencha"
- **THEN** the basket page shows only "Assam", with the amount 1

#### Scenario: Remove the last product
- **GIVEN** a basket with only 1 "sencha"
- **WHEN** the visitor clicks "Remove" on "sencha"
- **THEN** the basket page shows "Your basket is empty."

### Requirement: Amount not above the stock
The basket SHALL NOT hold more of a product than its stock. When the visitor
asks for more, the basket SHALL set the amount to the stock, and the basket
page SHALL say so with the stock number, for example "We have only 5 of
sencha.".

#### Scenario: Visitor asks for more than the stock
- **GIVEN** a basket with 1 "sencha" and a stock of 5
- **WHEN** the visitor sets the amount of "sencha" to 9 and clicks "Update"
- **THEN** the basket page shows "sencha" with the amount 5
- **AND** the page shows "We have only 5 of sencha."

### Requirement: Basket follows the current stock
Each time the basket shows, it SHALL check each line against the current
stock. When the stock is lower than the amount, the basket SHALL lower the
amount to the stock and say so. When the stock is 0, the basket SHALL take the
product out and say so. A message SHALL show once, on the next basket page.

#### Scenario: Stock drops below the amount
- **GIVEN** a basket with 4 "sencha"
- **AND** the stock of "sencha" then changes to 3
- **WHEN** the visitor opens `/basket`
- **THEN** "sencha" shows the amount 3, and the page shows "We have only 3 of sencha."
- **AND** when the visitor opens `/basket` again, the message does not show

#### Scenario: Product sells out while it is in the basket
- **GIVEN** a basket with 1 "sencha" and 1 "Assam"
- **AND** the stock of "sencha" then changes to 0
- **WHEN** the visitor opens `/basket`
- **THEN** the basket shows only "Assam"
- **AND** the page shows "sencha is out of stock now. We took it out of your basket."

### Requirement: Product no longer for sale
When a product in the basket no longer exists in the store data, the basket
SHALL take it out and the basket page SHALL say "A product in your basket is
no longer for sale. We took it out.".

#### Scenario: Product removed from the store data
- **GIVEN** a basket with 1 "sencha" and 1 "Assam"
- **AND** "sencha" is then removed from the store data
- **WHEN** the visitor opens `/basket`
- **THEN** the basket shows only "Assam"
- **AND** the page shows "A product in your basket is no longer for sale. We took it out."

### Requirement: Basket shows the current price
The basket SHALL show the price that a product has now, not the price it had
when it went in the basket. The line price and the total SHALL use that price.

#### Scenario: Price changes while the tea is in the basket
- **GIVEN** a basket with 2 "sencha" at 189 Kč
- **AND** the price of "sencha" then changes to 199 Kč
- **WHEN** the visitor opens `/basket`
- **THEN** "sencha" shows "199 Kč", the line price "398 Kč" and the total "398 Kč"

### Requirement: Basket stays in the browser for 2 hours
The store SHALL keep the basket only in the visitor's browser, in one cookie,
with no account and no login. The basket SHALL stay for 2 hours after its last
change, also when the visitor closes the browser. The store data file SHALL
hold no baskets.

#### Scenario: Visitor comes back within 2 hours
- **GIVEN** a visitor put 1 "sencha" in the basket and closed the browser
- **WHEN** the visitor opens the store again in the same browser 1 hour later
- **THEN** the basket holds 1 "sencha"

#### Scenario: Visitor comes back after 2 hours
- **GIVEN** a visitor changed the basket last 2 hours and 1 minute ago
- **WHEN** the visitor opens `/basket`
- **THEN** the page shows "Your basket is empty."

#### Scenario: Two browsers
- **GIVEN** a visitor has 1 "sencha" in the basket in one browser
- **WHEN** a visitor opens `/basket` in another browser
- **THEN** that page shows "Your basket is empty."

#### Scenario: No baskets in the data file
- **GIVEN** a visitor has 2 "sencha" in the basket
- **WHEN** the owner looks at the store data file
- **THEN** the data file holds nothing about the basket
- **AND** the stock of "sencha" is unchanged

### Requirement: No cookie without a basket
The store SHALL set no cookie on a visitor who has not changed the basket.
When the basket becomes empty, the store SHALL delete the basket cookie. The
store SHALL set no other cookie.

#### Scenario: First visit
- **WHEN** a new visitor opens `/` and then `/basket`
- **THEN** no response sets a cookie

#### Scenario: Last product removed
- **GIVEN** a basket with only 1 "sencha"
- **WHEN** the visitor removes "sencha"
- **THEN** the response deletes the basket cookie

### Requirement: Basket changes come only from the store pages
The store SHALL accept a basket change only from a page of the store itself.
A basket change that another site sends SHALL get status 403 and SHALL NOT
change the basket.

#### Scenario: Another site posts to the basket
- **GIVEN** a visitor with 1 "sencha" in the basket
- **WHEN** a page on another site makes the visitor's browser send "Add to basket" for "Assam"
- **THEN** the store answers with status 403
- **AND** the basket still holds only 1 "sencha"

### Requirement: Bad basket request
The store SHALL answer a basket change with no product, with a product that
does not exist, or with an amount that is not a whole number from 0 up, with
status 400 and a short page that links to the basket. The basket SHALL NOT
change. Any other method on a basket change address SHALL get status 405.

#### Scenario: Amount is not a number
- **GIVEN** a basket with 1 "sencha"
- **WHEN** a request sets the amount of "sencha" to "two"
- **THEN** the store answers with status 400 and a page with a link to `/basket`
- **AND** the basket still holds 1 "sencha"

#### Scenario: Product that does not exist
- **WHEN** a request adds the product number 99999
- **THEN** the store answers with status 400
- **AND** the basket does not change

### Requirement: Basket works on a phone
The basket page SHALL be usable on a screen 360 CSS pixels wide, with no
sideways scrolling. Each line SHALL show its name, price, amount field,
"Update" and "Remove" buttons and line price at that width. On the catalog,
the "Add to basket" button SHALL show at that width too.

#### Scenario: Narrow screen
- **GIVEN** a browser window 360 CSS pixels wide and a basket with 2 products
- **WHEN** the visitor opens `/basket`
- **THEN** the page is not wider than the window
- **AND** each line shows all its parts, and the total shows
