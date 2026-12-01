# Research — 002 basket

## U1 — Does the basket cookie need the visitor's consent, and how long may it live?

**Options looked at:** a 30-day persistent cookie, a cookie of a few hours, a session
cookie (no Max-Age), a consent banner.

**Answer:** A first-party cookie that holds only the basket, and is set when the
visitor clicks Add, is exempt from consent. No banner is needed, as long as the cookie
has no other purpose. But the exemption, as Article 29 WP Opinion 04/2012 (WP194)
reads it, covers a session cookie, or one that lives "a couple of hours" so that a
visitor who closes the browser by mistake gets the basket back. Nothing in WP194
allows 30 days. A longer life needs the visitor to ask the store to remember the
basket.

**Why:** WP194 §3.1 names shopping-cart cookies as exempt under criterion B: "clearly
needed to provide an information service explicitly requested by the user", "tied to
a user's action (such as clicking on a button)". §2.3: the life of the cookie must
fit the purpose; a basket may persist "for a couple of hours". §2.4: a cookie with
more than one purpose is exempt only if every purpose is. Czech act 127/2005 Coll.
§89(3) has the same exemption ("nezbytné … pro službu informační společnosti …
výslovně vyžádanou").

**Sources:**

- WP194, adopted 7 June 2012:
  https://ec.europa.eu/justice/article-29/documentation/opinion-recommendation/files/2012/wp194_en.pdf
  (read through https://Datenschutz.Hessen.de/sites/datenschutz.hessen.de/files/2022-11/wp_194.pdf, pp. 5-8)
- Act 127/2005 Coll. §89(3): https://www.zakonyprolidi.cz/cs/2005-127 (version valid
  1.11.2026-2.12.2026, read through a summary)

**Confidence:** medium-high. WP194 was read directly. It is not binding, and it is
older than the EDPB guidelines, which were not checked.

**Not found:** the text of Directive 2002/58/EC art. 5(3) (EUR-Lex returned empty);
any ÚOOÚ or ČTÚ guidance on how long a basket cookie may live.

## U2 — How big may one cookie be, and how many basket lines fit?

**Options looked at:** RFC 6265 §6.1, rfc6265bis, Chromium, Firefox and Safari
behavior, the Node HTTP server header limit.

**Answer:** Plan on 4096 bytes for the whole `Set-Cookie` line (name, `=`, value and
attributes). That is the strictest rule a browser uses today (Chrome). Node's server
accepts 16 KiB of request headers by default, so the request side is no limit. Product
ids are SQLite integers (src/datafile.ts:19), 10 products now. A line `id:amount;` is
about 6 bytes now and about 10 bytes with a 5-digit id and a 3-digit amount. So about
4050 bytes hold 400 to 650 lines. The basket has one line per product, so the size
needs no cap on lines while the catalog is small.

**Why:** RFC 6265 §6.1 asks browsers to allow "at least 4096 bytes per cookie", name,
value and attributes together. Chrome counts the whole line against 4096. Firefox
counts name + value against 4096 and Path against 1024. rfc6265bis §5.6 moves to
name + value 4096 and 1024 per attribute; Chrome has an intent to ship that, with no
date found.

**Sources:**

- https://www.rfc-editor.org/rfc/rfc6265#section-6.1
- https://httpwg.org/http-extensions/draft-ietf-httpbis-rfc6265bis.html §5.6
- https://groups.google.com/a/chromium.org/g/blink-dev/c/0N5BePVCPVo
- https://miketaylr.com/posts/2020/12/differences-in-cookie-length-restrictions.html
- https://nodejs.org/api/cli.html#--max-http-header-sizesize (default 16 KiB since
  v13.13.0)
- src/datafile.ts:19, src/catalog.ts (integer ids, 10 seed products)

**Confidence:** high for the RFC, Node and the repo. Medium for Chrome and Firefox.
Low for Safari (no Apple documentation found).

**Not found:** Safari's documented limit; the Chrome milestone of the rfc6265bis rule.
