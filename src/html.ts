const ESC: Record<string, string> = {
  "&": "&amp;",
  "<": "&lt;",
  ">": "&gt;",
  '"': "&quot;",
  "'": "&#39;",
};

/** Escape text for HTML. Every value that comes from a person or the database goes through it. */
export function esc(s: string): string {
  return s.replace(/[&<>"']/g, (c) => ESC[c]!);
}

/** Format hellers (1/100 CZK) as a price: "149 Kč", "129,50 Kč", "1 190 Kč". */
export function formatCzk(hellers: number): string {
  const whole = hellers % 100 === 0;
  const text = new Intl.NumberFormat("cs-CZ", {
    minimumFractionDigits: whole ? 0 : 2,
    maximumFractionDigits: whole ? 0 : 2,
  }).format(hellers / 100);
  return `${text.replace(/\s/g, " ")} Kč`;
}

/** "In stock" when there is stock, "Sold out" when there is none. */
export function stockLabel(stock: number): string {
  return stock > 0
    ? `<span class="stock-in">In stock</span>`
    : `<span class="stock-out">Sold out</span>`;
}

/** Wrap page content in the shop layout. `body` is trusted HTML. */
export function page(title: string, body: string): string {
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(title)} · Kettlebird</title>
<style>
body { font-family: system-ui, sans-serif; margin: 0; color: #222; background: #fbfaf6; }
header, main { max-width: 56rem; margin: 0 auto; padding: 1rem; }
header a { font-weight: bold; font-size: 1.4rem; color: #3d5a2f; text-decoration: none; }
img { max-width: 100%; height: auto; }
.grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(12rem, 1fr)); gap: 1rem; padding: 0; list-style: none; }
.price { font-weight: bold; }
.stock-in { color: #2d6a2d; }
.stock-out { color: #a33; }
.error { color: #a33; }
</style>
</head>
<body>
<header><a href="/">Kettlebird</a> <a href="/basket" style="font-size:1rem;margin-left:1rem">Basket</a></header>
<main>
${body}
</main>
</body>
</html>
`;
}
