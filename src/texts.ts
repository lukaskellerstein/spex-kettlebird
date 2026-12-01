// All texts of the app, in Czech, in one place (spec 001, D5).

export const t = {
  storeName: 'Kettlebird',
  storeTagline: 'Sypané čaje, konvice a šálky',

  kinds: {
    green: 'Zelené čaje',
    black: 'Černé čaje',
    oolong: 'Oolongy',
    herbal: 'Bylinné čaje',
    teaware: 'Konvice a šálky',
  },
  inStock: 'Skladem',
  soldOut: 'Vyprodáno',
  storeEmpty: 'Zatím tu nic není. Brzy přidáme naše čaje.',
  noPhoto: 'Bez fotky',
  /** Whole koruny, for example "1 290 Kč". The spaces are non-breaking. */
  price: (koruny: number) => `${String(koruny).replace(/\B(?=(\d{3})+(?!\d))/g, ' ')} Kč`,

  addToBasket: 'Do košíku',
  basketTitle: 'Košík',
  basketEmpty: 'Košík je prázdný.',
  basketProduct: 'Zboží',
  basketPrice: 'Cena za kus',
  basketQuantity: 'Počet',
  basketLineTotal: 'Celkem',
  basketChange: 'Změnit',
  basketRemove: 'Odebrat',
  backToStore: 'Zpět do obchodu',
  basketNotice: {
    limit: 'Víc kusů nemáme skladem. V košíku je tolik, kolik máme.',
    unavailable: 'Toto zboží je vyprodané nebo už není v nabídce.',
    invalid: 'Počet zadejte jako celé číslo, 0 nebo více.',
  },
  /** A basket line changed because the stock dropped. `now` 0: the line was removed. */
  basketFix: (name: string, now: number) =>
    now === 0
      ? `${name}: už není skladem, z košíku jsme položku odebrali.`
      : `${name}: skladem je už jen ${now} ks, počet v košíku jsme snížili.`,

  notFoundTitle: 'Stránka nenalezena',
  notFoundText: 'Tuto stránku jsme nenašli.',
  badRequestTitle: 'Chybný požadavek',
  badRequestText: 'Tento požadavek neumíme zpracovat.',
  serverErrorTitle: 'Chyba',
  serverErrorText: 'Něco se pokazilo. Zkuste to prosím znovu.',

  invalidKind: (kind: string) => `Neznámý druh zboží: ${kind}`,
  invalidPrice: 'Cena musí být celé číslo, 0 nebo více.',
  invalidStock: 'Počet na skladě musí být celé číslo, 0 nebo více.',
  invalidPhotoType: (type: string) => `Tento typ fotky neumíme uložit: ${type}. Použijte JPEG, PNG, WebP nebo SVG.`,

  seedDone: (count: number, file: string) => `Ukázkové zboží přidáno (${count} položek) do ${file}.`,
  seedRefused: (file: string) =>
    `Datový soubor ${file} už zboží má. Ukázkové zboží jde přidat jen do prázdného souboru. Nic se nezměnilo.`,

  running: (url: string) => `Kettlebird běží na ${url}`,
  dataFile: (file: string) => `Datový soubor: ${file}`,
  dataFileTooNew: (file: string, fileVersion: number, appVersion: number) =>
    `Datový soubor ${file} je novější (verze ${fileVersion}) než tato aplikace (verze ${appVersion}). Spusťte novější verzi aplikace.`,
};
