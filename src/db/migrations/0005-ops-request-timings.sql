-- Request durations per hour, timing label and histogram bucket (AD-23), so a
-- week's p95 can be read from the data file. A bucket counts durations from
-- from_ms up to the next bucket edge; the edges live in src/ops/timing.ts.
CREATE TABLE request_timings (
  hour_at TEXT NOT NULL CHECK (hour_at GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]T[0-9][0-9]:00:00.000Z'),
  label TEXT NOT NULL CHECK (label IN ('shop', 'checkout', 'admin', 'system')),
  from_ms INTEGER NOT NULL CHECK (from_ms >= 0),
  count INTEGER NOT NULL CHECK (count > 0),
  PRIMARY KEY (hour_at, label, from_ms)
) STRICT;
