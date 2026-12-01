-- The store's one settings row (AD-7): currency, home country, locale and time
-- zone, written by `npm run cli -- init`. Boot refuses to serve without it.
CREATE TABLE store_settings (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  currency TEXT NOT NULL CHECK (length(currency) = 3 AND currency = upper(currency)),
  home_country TEXT NOT NULL CHECK (length(home_country) = 2 AND home_country = upper(home_country)),
  locale TEXT NOT NULL CHECK (length(locale) > 0),
  time_zone TEXT NOT NULL CHECK (length(time_zone) > 0)
) STRICT;
