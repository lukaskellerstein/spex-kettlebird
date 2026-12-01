// The catalog: the product groups, the Product type and the 10 products of the seed.

export type Group = "Green" | "Black" | "Oolong" | "Herbal" | "Teapots and cups";

// The 5 groups in the order of the store page.
export const GROUPS: readonly Group[] = ["Green", "Black", "Oolong", "Herbal", "Teapots and cups"];

export interface Product {
  id: number;
  name: string;
  group: Group;
  text: string;
  priceCzk: number;
  stock: number;
  photo: string;
}

// The 10 products of the first start (contracts/start.md). Photo: the product name in
// lower case, each space a dash, plus .svg (D4).
export const SEED: readonly Omit<Product, "id">[] = [
  {
    name: "Sencha",
    group: "Green",
    text: "Steamed green tea from Japan, fresh and grassy, with a sweet finish. A 100 g pack.",
    priceCzk: 189,
    stock: 10,
    photo: "sencha.svg",
  },
  {
    name: "Gunpowder",
    group: "Green",
    text: "Green tea from China, rolled into small pellets that open in the cup. Full and a little smoky. A 100 g pack.",
    priceCzk: 149,
    stock: 10,
    photo: "gunpowder.svg",
  },
  {
    name: "Assam",
    group: "Black",
    text: "Strong black tea from India, malty and dark, good with milk. A 100 g pack.",
    priceCzk: 159,
    stock: 10,
    photo: "assam.svg",
  },
  {
    name: "Darjeeling",
    group: "Black",
    text: "Light black tea from the hills of India, with a taste of muscat grapes. A 100 g pack.",
    priceCzk: 249,
    stock: 10,
    photo: "darjeeling.svg",
  },
  {
    name: "Tieguanyin",
    group: "Oolong",
    text: "Rolled oolong from Fujian, China, floral and creamy. A 100 g pack.",
    priceCzk: 229,
    stock: 10,
    photo: "tieguanyin.svg",
  },
  {
    name: "Da Hong Pao",
    group: "Oolong",
    text: "Roasted oolong from the Wuyi mountains of China, deep, with a mineral finish. A 100 g pack.",
    priceCzk: 349,
    stock: 0,
    photo: "da-hong-pao.svg",
  },
  {
    name: "Chamomile",
    group: "Herbal",
    text: "Whole chamomile flowers, mild and calm, with no caffeine. A 100 g pack.",
    priceCzk: 119,
    stock: 10,
    photo: "chamomile.svg",
  },
  {
    name: "Peppermint",
    group: "Herbal",
    text: "Dried peppermint leaves, cool and bright, with no caffeine. A 100 g pack.",
    priceCzk: 109,
    stock: 10,
    photo: "peppermint.svg",
  },
  {
    name: "Cast-iron teapot",
    group: "Teapots and cups",
    text: "A black cast-iron teapot for 0.8 litres, with a steel strainer inside.",
    priceCzk: 1290,
    stock: 10,
    photo: "cast-iron-teapot.svg",
  },
  {
    name: "Porcelain cup",
    group: "Teapots and cups",
    text: "A white porcelain cup for 200 ml, with no handle.",
    priceCzk: 199,
    stock: 10,
    photo: "porcelain-cup.svg",
  },
];
