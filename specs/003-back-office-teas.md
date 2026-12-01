# 003 Back office teas

Epic: kb-h3n

## Why
Kettlebird is two people. They add a tea, change its text, its price and its stock, and
hide a tea that they stopped selling. Only the two of them can get in.

## What
- A back office under `/admin`, in Czech. Only a signed-in account gets in.
- A command on the store's computer adds an account or sets a new password.
- A list of all products, the hidden ones too.
- Add a product. Change its name, kind, text, price, stock and photo.
- Hide a product, and show it again.

## Not this
- Orders, settings and backup: 004.
- Sizes: 005.
- A sign-up page or a "forgot password" mail: D1.
- Delete a product: not in the words. Hide does the job, and old orders keep their copy.

## Acceptance
- A1 `npm run account -- <email>` adds an account, or sets a new password for an account
  that exists. It reads the password from the terminal, not from its arguments. The data
  file keeps only a salted scrypt hash of each password.
- A2 There is no sign-up page. The sign-in page takes email and password. A wrong email
  or a wrong password shows the same message.
- A3 Every `/admin` page and action, except sign-in, sends a visitor who is not signed in
  to the sign-in page. Sign-out ends the session.
- A4 The session cookie is HttpOnly and SameSite=Strict. Every back office form that
  changes data checks a CSRF token.
- A5 The product list shows every product, the hidden ones too, with kind, price, stock,
  and hidden or shown.
- A6 An owner adds a product with name, kind, short text, price, stock and photo, and
  changes each of them later. A missing name, a negative price or stock, or a photo that
  is not JPEG, PNG or WebP, or is over 5 MB, shows a message and saves nothing.
- A7 A new or changed product shows on the store page at once.
- A8 Hide takes a product off the store page, and it cannot go into a basket or be paid
  for. Show puts it back.
- A9 After 5 wrong passwords for one email in 15 minutes, sign-in for that email stops for
  15 minutes.

## Your words
- IDEA.md lines 15–17: "We are two people. We add a tea, change its text, its price and
  its stock, and we hide a tea that we stopped selling." and "Only the two of us can get
  in."

## Decisions
- D1 2026-12-01 Sign-in: email and password, only for the two owners. A command on the
  store's computer adds an account or sets a new password. No sign-up page, no "forgot
  password" mail (answer 3: ok).
- D2 2026-12-01 Passwords: scrypt from `node:crypto`, so no extra package.
- D3 2026-12-01 Sessions live in the data file and end 7 days after the last use.
- D4 2026-12-01 The account command asks for the password twice and takes 12 characters or
  more. The email is kept in small letters, so `Jana@…` and `jana@…` are one account.
- D5 2026-12-01 A new password from the account command ends every session of that
  account. The data file keeps only a hash of each session token. The sign-in form has its
  own CSRF token, kept in a short cookie, because there is no session yet.
- D6 2026-12-01 Product form limits: a name of up to 200 characters, a short text of up to
  1000 characters, and price and stock as whole numbers of up to 7 digits.
- D7 2026-12-01 Photos: a photo is optional. 5 MB is 5 × 1024 × 1024 bytes. The type comes
  from the first bytes of the file, not from its name. A form body over 20 MB gets a page
  with the message, and the form is not kept. Each new photo gets a new URL, so a browser
  never shows the old photo from its cache.
- D8 2026-12-01 The stop starts at the 5th wrong password and lasts 15 minutes from it.
  Tries during a stop do not make it longer. A right password starts the count again. An
  email with no account is counted and stopped the same way.

## Changes
- 2026-12-01 written from IDEA.md and the answers of 2026-12-01 · "Build the whole Kettlebird store described in IDEA.md." · kb-h3n
