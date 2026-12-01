import { t } from './texts.ts';

const escapes: Record<string, string> = {
  '&': '&amp;',
  '<': '&lt;',
  '>': '&gt;',
  '"': '&quot;',
  "'": '&#39;',
};

/** Makes text safe to put inside HTML. */
export function esc(text: string | number): string {
  return String(text).replace(/[&<>"']/g, (c) => escapes[c]!);
}

/** The header of the store pages: the name and the basket link. */
const storeHeader = `<header><div><a href="/"><h1>${esc(t.storeName)}</h1></a><p>${esc(t.storeTagline)}</p></div><nav><a href="/basket">${esc(t.basketTitle)}</a></nav></header>`;

/** A whole HTML page in Czech. `body` and `header` must already be safe HTML. */
export function layout(title: string, body: string, header = storeHeader): string {
  return `<!doctype html>
<html lang="cs">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(title)}</title>
<style>
  body { margin: 0; font-family: system-ui, sans-serif; color: #2b2622; background: #faf7f2; }
  header, main { max-width: 64rem; margin: 0 auto; padding: 1rem; }
  header { border-bottom: 1px solid #e4dccf; }
  header a { color: inherit; text-decoration: none; }
  header h1 { margin: 0; }
  header p { margin: .25rem 0 0; color: #6b6258; }
  h2 { margin: 2rem 0 1rem; }
  .products { display: grid; grid-template-columns: repeat(auto-fill, minmax(15rem, 1fr)); gap: 1rem; }
  .product { background: #fff; border: 1px solid #e4dccf; border-radius: .5rem; overflow: hidden; }
  .product img, .product .no-photo { display: block; width: 100%; height: auto; aspect-ratio: 4 / 3; object-fit: cover; }
  .product .no-photo { display: grid; place-items: center; background: #efe8dc; color: #6b6258; }
  .product h3, .product p { margin: .5rem 1rem; }
  .product .text { color: #4a433c; }
  .product .price { font-weight: 600; font-size: 1.1rem; }
  .product .stock { margin-bottom: 1rem; font-size: .9rem; }
  .stock.in { color: #2f6b2f; }
  .stock.out { color: #a33a2a; }
  header { display: flex; flex-wrap: wrap; align-items: baseline; justify-content: space-between; gap: .5rem; }
  nav a { font-weight: 600; }
  .product form { margin: 0 1rem 1rem; }
  .product .sizes { list-style: none; margin: .5rem 1rem 1rem; padding: 0; }
  .product .size { display: flex; flex-wrap: wrap; align-items: baseline; gap: .5rem; padding: .35rem 0; border-top: 1px solid #efe8dc; }
  .product .size .stock { margin: 0; }
  .product .size form { display: inline; margin: 0 0 0 auto; }
  button { font: inherit; padding: .35rem .8rem; border: 1px solid #8a6d4b; border-radius: .35rem; background: #fff; cursor: pointer; }
  .notice { padding: .5rem 1rem; border-left: .25rem solid #a33a2a; background: #fff; }
  table.basket { width: 100%; border-collapse: collapse; background: #fff; }
  table.basket th, table.basket td { padding: .5rem; border-bottom: 1px solid #e4dccf; text-align: left; }
  table.basket .money { text-align: right; white-space: nowrap; }
  table.basket input[type=number] { width: 4.5rem; }
  table.basket tfoot th { text-align: right; font-weight: normal; }
  table.basket tr.total th, table.basket tr.total td { font-weight: 700; }
  a.button { display: inline-block; padding: .5rem 1rem; border-radius: .35rem; background: #8a6d4b; color: #fff; text-decoration: none; font-weight: 600; }
  form.checkout { max-width: 30rem; }
  .field { margin: 0 0 1rem; }
  .field label { display: block; margin-bottom: .25rem; font-weight: 600; }
  .field input[type=text], .field input[type=email] { box-sizing: border-box; width: 100%; padding: .4rem; font: inherit; }
  .field .error { margin: .25rem 0 0; color: #a33a2a; }
  .field.tick label { display: inline; }
  .field.tick .links { margin: .25rem 0 0; font-size: .9rem; }
  .legal { max-width: 45rem; }
  nav form { display: inline; margin-left: 1rem; }
  form.admin { max-width: 30rem; }
  .field input[type=password], .field input[type=number], .field select, .field textarea { box-sizing: border-box; width: 100%; padding: .4rem; font: inherit; }
</style>
</head>
<body>
${header}
<main>
${body}
</main>
</body>
</html>
`;
}
