/**
 * Fills an empty store with demo products, so there is something to click.
 * Does nothing if the store already has products.
 *
 *   npm run seed
 */
import { listProducts, saveProduct, type Category } from '../src/catalog.ts';
import { loadConfig } from '../src/config.ts';
import { openDb } from '../src/db.ts';

type Demo = { category: Category; name: string; description: string; prices: number[]; stock: number[] };

const DEMO: Demo[] = [
  {
    category: 'green',
    name: 'Sencha Kagoshima',
    description: 'Svěží japonský zelený čaj z jihu ostrova Kjúšú. Travnatá vůně, sladká dochuť.\n\nVoda 70 °C, 1–2 minuty.',
    prices: [89, 159, 349],
    stock: [12, 8, 3],
  },
  {
    category: 'green',
    name: 'Jasmínové perly',
    description: 'Ručně stáčené lístky, provoněné čerstvými květy jasmínu. Perly se ve vodě pomalu rozvinou.\n\nVoda 75 °C, 2–3 minuty.',
    prices: [129, 239, 549],
    stock: [6, 4, 0],
  },
  {
    category: 'black',
    name: 'Assam Mangalam',
    description: 'Silný sladový černý čaj z indického Ásámu. Dobrý k snídani, snese i mléko.\n\nVoda 95 °C, 3–4 minuty.',
    prices: [69, 119, 269],
    stock: [20, 15, 5],
  },
  {
    category: 'black',
    name: 'Darjeeling First Flush',
    description: 'Jarní sklizeň z podhůří Himálaje. Lehký, květinový, s tónem muškátového hroznu.\n\nVoda 90 °C, 3 minuty.',
    prices: [149, 279, 649],
    stock: [4, 2, 1],
  },
  {
    category: 'oolong',
    name: 'Tie Guan Yin',
    description: 'Polofermentovaný čaj z Fu-ťienu. Krémový, květinový, vydrží několik nálevů.\n\nVoda 90 °C, 1 minuta, nálev opakujte.',
    prices: [119, 219, 499],
    stock: [10, 6, 2],
  },
  {
    category: 'oolong',
    name: 'Oriental Beauty',
    description: 'Tchajwanský oolong s medovou chutí. Lístky okusují cikády, a tím čaj sládne.\n\nVoda 85 °C, 2 minuty.',
    prices: [169, 319, 749],
    stock: [3, 0, 0],
  },
  {
    category: 'herbal',
    name: 'Máta peprná',
    description: 'Celé lístky máty z české farmy. Osvěží teplá i studená.\n\nVoda 100 °C, 5 minut.',
    prices: [49, 89, 189],
    stock: [25, 18, 9],
  },
  {
    category: 'herbal',
    name: 'Rooibos s pomerančem',
    description: 'Jihoafrický keř bez kofeinu, s kůrou pomeranče. Dobrý i večer a pro děti.\n\nVoda 100 °C, 5–7 minut.',
    prices: [59, 99, 219],
    stock: [14, 10, 4],
  },
  {
    category: 'teapot',
    name: 'Litinová konvice Tetsubin, 0,8 l',
    description: 'Japonská litinová konvice se smaltem uvnitř a nerezovým sítkem. Drží teplo dlouho.',
    prices: [1290],
    stock: [3],
  },
  {
    category: 'teapot',
    name: 'Skleněná konvice se sítkem, 0,6 l',
    description: 'Z tepelně odolného skla. Vidíte, jak se lístky rozvinou.',
    prices: [590],
    stock: [7],
  },
  {
    category: 'cup',
    name: 'Gaiwan, bílý porcelán',
    description: 'Miska s pokličkou a podšálkem, 120 ml. Tradiční způsob, jak připravit oolong.',
    prices: [390],
    stock: [5],
  },
  {
    category: 'cup',
    name: 'Ručně točený šálek',
    description: 'Kameninový šálek od keramičky z Vysočiny, 150 ml. Každý kus je trochu jiný.',
    prices: [290],
    stock: [0],
  },
];

const config = loadConfig();
const db = openDb(config.dbFile);

if (listProducts(db, { includeHidden: true }).length > 0) {
  console.log('The store already has products. Nothing to do.');
} else {
  for (const d of DEMO) {
    const sizes = d.prices.length === 3 ? [50, 100, 250] : [null];
    saveProduct(
      db,
      {
        category: d.category,
        name: d.name,
        description: d.description,
        visible: true,
        photo: null,
        removePhoto: false,
        variants: sizes.map((sizeGrams, i) => ({
          sizeGrams,
          active: true,
          price: d.prices[i]! * 100,
          stock: d.stock[i]!,
          stockShown: null,
        })),
      },
      null,
    );
  }
  console.log(`Added ${DEMO.length} demo products to ${config.dbFile}.`);
}
db.close();
