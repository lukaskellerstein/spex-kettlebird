// All prices are whole numbers of haléře (1 Kč = 100 haléřů).
// This is the one place that turns a price into text.

const czk = new Intl.NumberFormat('cs-CZ', {
  style: 'currency',
  currency: 'CZK',
  trailingZeroDisplay: 'stripIfInteger',
});

export function formatPrice(halere: number): string {
  if (!Number.isInteger(halere)) {
    throw new RangeError(`A price must be a whole number of haléře, got ${halere}`);
  }
  return czk.format(halere / 100);
}
