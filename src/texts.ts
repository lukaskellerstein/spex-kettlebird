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
    unpaid: 'Platba neproběhla, objednávka není zaplacená. Zboží zůstává v košíku.',
  },
  /** A basket line changed because the stock dropped. `now` 0: the line was removed. */
  basketFix: (name: string, now: number) =>
    now === 0
      ? `${name}: už není skladem, z košíku jsme položku odebrali.`
      : `${name}: skladem je už jen ${now} ks, počet v košíku jsme snížili.`,

  toCheckout: 'K pokladně',
  subtotal: 'Mezisoučet',
  shipping: 'Doprava',
  total: 'Celkem k úhradě',
  checkoutTitle: 'Pokladna',
  checkoutAddress: 'Doručovací adresa',
  shipsOnlyInCzechia: 'Zboží posíláme jen v rámci České republiky.',
  checkoutLabels: {
    name: 'Jméno a příjmení',
    street: 'Ulice a číslo domu',
    city: 'Město',
    postalCode: 'PSČ',
    email: 'E-mail',
  },
  checkoutErrors: {
    nameMissing: 'Vyplňte jméno a příjmení.',
    streetMissing: 'Vyplňte ulici a číslo domu.',
    streetNoNumber: 'Doplňte číslo domu.',
    cityMissing: 'Vyplňte město.',
    postalCodeMissing: 'Vyplňte PSČ.',
    postalCodeWrong: 'PSČ má 5 číslic, například 110 00.',
    emailMissing: 'Vyplňte e-mail.',
    emailWrong: 'Zadejte e-mail ve tvaru jana@example.cz.',
    tooLong: 'Tento text je moc dlouhý.',
    termsMissing: 'Bez souhlasu s obchodními podmínkami nemůžeme objednávku přijmout.',
  },
  acceptTerms: 'Souhlasím s obchodními podmínkami',
  readTerms: 'Přečtěte si',
  and: 'a',
  termsLink: 'obchodní podmínky',
  privacyLink: 'zásady ochrany osobních údajů',
  termsTitle: 'Obchodní podmínky',
  termsMissing: 'Text obchodních podmínek zatím chybí. Doplníme ho co nejdřív.',
  privacyTitle: 'Ochrana osobních údajů',
  privacyMissing: 'Text o ochraně osobních údajů zatím chybí. Doplníme ho co nejdřív.',
  checkoutFormHasErrors: 'Ve formuláři je chyba. Opravte prosím označená pole.',
  checkoutSubmit: 'Pokračovat k platbě',
  checkoutStockChanged: 'Než jsme spustili platbu, změnil se stav skladu. Platba nezačala. Zkontrolujte prosím košík a pokračujte znovu.',

  fakePayTitle: 'Testovací platba',
  fakePayText: 'Toto je zkušební platební brána. Žádné skutečné peníze se neplatí.',
  fakePayAmount: 'Částka:',
  fakePay: 'Zaplatit',
  fakeCancel: 'Zrušit platbu',

  thanksTitle: 'Děkujeme za objednávku',
  orderNumber: (number: string) => `Číslo objednávky: ${number}`,
  thanksText: 'Platba proběhla. Zboží vám pošleme co nejdřív.',
  paymentPendingTitle: 'Čekáme na platbu',
  paymentPending: 'Platba ještě není dokončená. Obnovte prosím tuto stránku za chvíli.',

  mail: {
    subject: (number: string) => `Kettlebird: potvrzení objednávky ${number}`,
    greeting: 'Dobrý den,',
    intro: 'děkujeme za vaši objednávku. Platba proběhla v pořádku.',
    items: 'Zboží:',
    line: (name: string, quantity: number, price: number) =>
      `${name}: ${quantity} × ${t.price(price)} = ${t.price(quantity * price)}`,
    total: 'Celkem zaplaceno',
    address: 'Doručovací adresa:',
    closing: 'Zboží vám pošleme co nejdřív.',
  },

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

  admin: {
    title: 'Administrace',
    signInTitle: 'Přihlášení do administrace',
    email: 'E-mail',
    password: 'Heslo',
    signIn: 'Přihlásit se',
    signInWrong: 'Špatný e-mail nebo heslo.',
    signOut: 'Odhlásit se',
    signedInAs: (email: string) => `Přihlášen(a): ${email}`,
    formExpiredTitle: 'Formulář vypršel',
    formExpiredText: 'Formulář je starý nebo neplatný. Načtěte stránku znovu a zkuste to ještě jednou.',
    products: 'Zboží',
    noProducts: 'Zatím tu není žádné zboží.',
    name: 'Název',
    kind: 'Druh',
    price: 'Cena',
    stock: 'Skladem',
    state: 'Stav',
    shown: 'V nabídce',
    hidden: 'Skryto',
    hide: 'Skrýt',
    show: 'Zobrazit',
  },

  account: {
    usage: 'Použití: npm run account -- <e-mail>. Heslo se pak zadá v terminálu.',
    noPasswordInArgs:
      'Heslo do příkazu nepište, zůstalo by v historii terminálu. Použití: npm run account -- <e-mail>. Heslo se pak zadá v terminálu.',
    badEmail: (email: string) => `Toto není e-mail: ${email}`,
    askPassword: (email: string) => `Heslo pro ${email}: `,
    askAgain: 'Heslo znovu: ',
    tooShort: (min: number) => `Heslo musí mít aspoň ${min} znaků. Nic se nezměnilo.`,
    notSame: 'Hesla nejsou stejná. Nic se nezměnilo.',
    added: (email: string) => `Účet ${email} je přidán.`,
    changed: (email: string) => `Účet ${email} má nové heslo.`,
  },

  running: (url: string) => `Kettlebird běží na ${url}`,
  dataFile: (file: string) => `Datový soubor: ${file}`,
  dataFileTooNew: (file: string, fileVersion: number, appVersion: number) =>
    `Datový soubor ${file} je novější (verze ${fileVersion}) než tato aplikace (verze ${appVersion}). Spusťte novější verzi aplikace.`,
};
