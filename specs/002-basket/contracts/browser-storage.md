# Contract: the basket in the browser

The basket is the visitor's, and lives only in their browser (FR-022,
FR-025). This file fixes how it is stored, so that 003 (checkout) and 009
(sizes) can read it.

---

## Key and value

- Storage: `window.localStorage`.
- Key: `kettlebird.basket`.
- Value: JSON text.

```json
{
  "v": 1,
  "lines": [
    { "id": 12, "amount": 2, "name": "Sencha" },
    { "id": 1, "amount": 1, "name": "Cast-iron teapot" }
  ]
}
```

| Field | Rule |
|:--|:--|
| `v` | The number `1`. |
| `lines` | Array, 0 to 200 items, in the order the visitor added them. |
| `lines[].id` | Whole number ≥ 1. Unique in the array. |
| `lines[].amount` | Whole number from 1 to 999. |
| `lines[].name` | String, 1 to 200 characters. |

An empty basket is `{ "v": 1, "lines": [] }`, or no key at all. Both mean the
same.

Nothing else is stored: no price, no stock, no time, no visitor data
(FR-012, FR-023, 001 FR-011).

## Read rules

The script reads the key on every page load, and on the `storage` event (a
change from another tab).

| Value found | What the script does |
|:--|:--|
| No key | Empty basket. |
| Not JSON, not an object, or `v` is not `1` | Empty basket. No error shown. |
| A line that breaks a rule | Drop that line. Keep the rest. |
| Two lines with one `id` | Join them. Add the amounts, up to 999. |

## Write rules

- The script writes the whole value after each server answer, with the
  `lines` from that answer. So the stored basket is always the checked one.
- "Remove" and an amount change write at once, before the server call. If the
  call fails, the change stays, and the next call checks it.
- A write that throws (storage full, or not allowed) switches the script to
  the memory mode below.

## Memory mode (FR-029)

If `localStorage` throws on the start test (write, read, delete the key
`kettlebird.test`), the script keeps the basket in memory.

- The basket link and the "Back to the store" link carry the basket after `#`:
  `/basket#b=12.2,1.1`. Format: `{id}.{amount}`, lines joined by `,`. No
  names.
- On load, the script reads `#b=` only in memory mode.
- The basket is gone when the visitor closes the page or types a new address.

## Tabs

Two tabs share one `localStorage`. On the `storage` event, the script updates
the item count in the basket link. On the basket page, it also asks the server
for the lines again. The last write wins (spec story 4, scenario 2).

## For later features

- 003 (checkout) reads this value, and empties it after the order (FR-024).
  An empty basket is the value `{ "v": 1, "lines": [] }`.
- 009 (sizes) changes the line shape. It must use `v: 2`, and read `v: 1`
  lines as the 100 g size.
