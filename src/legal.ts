import type { Config } from './config.ts';
import { formatCzk } from './format.ts';
import { oneLine, returnAddressOf, type Seller } from './seller.ts';

/**
 * The legal texts of the store: terms (obchodní podmínky) and privacy
 * (ochrana osobních údajů). One source gives the web page and the plain text
 * that goes with the order confirmation.
 *
 * These texts are a starting point, written for this store. A lawyer must
 * read them before the store goes live.
 *
 * Change TERMS_VERSION (the date the new text starts to apply) on every
 * change of the terms. Each order keeps the version that its customer accepted.
 */
export const TERMS_VERSION = '2026-12-01';

/** A paragraph, or a bullet list. */
export type Block = string | string[];
export type Section = { title: string; blocks: Block[] };
export type LegalDoc = { title: string; intro: string; sections: Section[] };

export const WITHDRAWAL_DAYS = 14;

const missing = (what: string) => `[chybí ${what} – doplňte v administraci]`;

/** "2026-12-01" → "1. 12. 2026" */
export function czDate(isoDay: string): string {
  const [y, m, d] = isoDay.split('-').map(Number);
  return `${d}. ${m}. ${y}`;
}

/** "Jana Nováková, IČO 12345678, sídlo Dlouhá 12, 110 00 Praha 1" */
export function sellerLine(seller: Seller): string {
  return [
    seller.name || missing('jméno prodávajícího'),
    `IČO ${seller.ico || missing('IČO')}`,
    ...(seller.vatPayer ? [`DIČ ${seller.dic || missing('DIČ')}`] : []),
    `sídlo ${oneLine(seller.address) || missing('sídlo')}`,
  ].join(', ');
}

function contactLine(seller: Seller, config: Config): string {
  return `e-mail ${config.shopEmail}${seller.phone ? `, telefon ${seller.phone}` : ''}`;
}

export function termsDoc(seller: Seller, config: Config): LegalDoc {
  const shipping = formatCzk(config.shippingPrice);
  const withdrawUrl = `${config.baseUrl}/odstoupeni`;
  const returnTo = oneLine(returnAddressOf(seller)) || missing('adresa pro vrácení zboží');
  return {
    title: 'Obchodní podmínky',
    intro: `Platí od ${czDate(TERMS_VERSION)} pro nákupy v internetovém obchodě ${config.shopName} na adrese ${config.baseUrl}.`,
    sections: [
      {
        title: 'Prodávající',
        blocks: [
          `Prodávající: ${sellerLine(seller)}.${seller.register ? ` ${seller.register}` : ''}`,
          `Kontakt: ${contactLine(seller, config)}.`,
          'Kupující je zákazník, který v obchodě nakupuje. Části o odstoupení od smlouvy a o reklamaci spotřebitele platí pro kupujícího, který je spotřebitel.',
        ],
      },
      {
        title: 'Objednávka a uzavření smlouvy',
        blocks: [
          'Zboží s cenami na webu není závazná nabídka (§ 1732 odst. 2 občanského zákoníku se nepoužije). Odeslaná objednávka je návrh na uzavření smlouvy.',
          'Postup: kupující vloží zboží do košíku, v pokladně vyplní jméno, e-mail a doručovací adresu, potvrdí souhlas s těmito podmínkami a stiskne tlačítko „Objednat s povinností platby“. Potom zaplatí na platební bráně.',
          'Před odesláním objednávky může kupující v košíku i v pokladně zkontrolovat a změnit zboží, počet kusů i své údaje.',
          'Kupní smlouva vzniká, když prodávající přijme platbu za objednávku. Potom pošle kupujícímu e-mailem potvrzení objednávky a tyto podmínky.',
          'Smlouva se uzavírá v češtině. Prodávající smlouvu (objednávku a tyto podmínky) ukládá v elektronické podobě. Třetím osobám není přístupná.',
          'Náklady na internetové připojení a telefon platí kupující podle svého tarifu. Prodávající za ně nic navíc neúčtuje.',
        ],
      },
      {
        title: 'Cena a platba',
        blocks: [
          seller.vatPayer
            ? 'Ceny na webu jsou konečné a zahrnují DPH.'
            : 'Prodávající není plátcem DPH. Ceny na webu jsou konečné.',
          `Doprava stojí ${shipping} za objednávku. Jiné poplatky nejsou.`,
          `Objednávka se platí předem online, přes platební bránu. Když platba nepřijde do ${config.unpaidOrderMinutes} minut, objednávka se zruší a zboží se vrátí na sklad.`,
          'Doklad o koupi pošle prodávající na požádání e-mailem.',
        ],
      },
      {
        title: 'Dodání',
        blocks: [
          'Zboží doručujeme jen v České republice, na adresu z objednávky.',
          `Zboží odešleme do ${seller.deliveryDays} pracovních dnů od přijetí platby. Když to nepůjde, kupujícímu napíšeme.`,
          'Při převzetí zkontrolujte, že zásilka není poškozená. Poškozenou zásilku nepřebírejte, nebo poškození zapište s dopravcem a dejte nám vědět.',
        ],
      },
      {
        title: 'Odstoupení od smlouvy',
        blocks: [
          `Spotřebitel může od smlouvy odstoupit bez udání důvodu do ${WITHDRAWAL_DAYS} dnů od převzetí zboží. Když přijde zboží z jedné objednávky ve více zásilkách, lhůta běží od převzetí poslední zásilky.`,
          'Jak odstoupit:',
          [
            `online formulářem „Odstoupit od smlouvy zde“ na adrese ${withdrawUrl} – přijetí hned potvrdíme e-mailem,`,
            `nebo e-mailem na ${config.shopEmail} či dopisem na adresu sídla. Můžete použít vzorový formulář na konci těchto podmínek, ale není povinný.`,
          ],
          'Lhůta je dodržená, když odstoupení odešlete před jejím koncem.',
          `Zboží pošlete zpět do ${WITHDRAWAL_DAYS} dnů od odstoupení na adresu: ${returnTo}. Náklady na vrácení zboží platí spotřebitel. Zboží neposílejte na dobírku.`,
          `Peníze vrátíme do ${WITHDRAWAL_DAYS} dnů od odstoupení, včetně dopravy ${shipping}, stejným způsobem, jakým spotřebitel platil (jiným jen s jeho souhlasem a bez poplatků). Peníze nemusíme vrátit dříve, než zboží dostaneme zpět nebo než spotřebitel doloží, že ho odeslal.`,
          'Když se hodnota zboží sníží tím, že s ním spotřebitel zacházel jinak, než je nutné k seznámení se zbožím, může prodávající požadovat náhradu.',
          'Od smlouvy nelze odstoupit u zboží v uzavřeném obalu, které spotřebitel z obalu vyňal a které z hygienických důvodů nelze vrátit (§ 1837 občanského zákoníku). U čaje to platí, když je porušený jeho uzavřený obal.',
        ],
      },
      {
        title: 'Vady zboží a reklamace',
        blocks: [
          'Prodávající odpovídá za to, že zboží při převzetí nemá vady. Spotřebitel může vadu uplatnit, když se projeví do 24 měsíců od převzetí. Je-li na zboží nebo obalu vyznačena doba, po kterou lze zboží použít (u čaje datum minimální trvanlivosti), platí tato doba.',
          `Jak reklamovat: napište na ${config.shopEmail}. Uveďte číslo objednávky, popište vadu a přiložte fotku. Když o to požádáme, pošlete zboží na adresu: ${returnTo}.`,
          'Spotřebitel může žádat opravu nebo výměnu zboží. Když to nejde, nebo když vadu neodstraníme včas, může žádat slevu nebo od smlouvy odstoupit.',
          'Přijetí reklamace potvrdíme e-mailem. Reklamaci vyřídíme bez zbytečného odkladu, nejpozději do 30 dnů od jejího uplatnění, a o vyřízení pošleme potvrzení. Oprávněné náklady na reklamaci uhradíme.',
        ],
      },
      {
        title: 'Stížnosti a spory',
        blocks: [
          `Stížnosti pište na ${config.shopEmail}.`,
          'Spor se spotřebitelem lze řešit i mimosoudně. Příslušným subjektem je Česká obchodní inspekce, https://adr.coi.cz.',
          'Dozor nad prodejem vykonává Česká obchodní inspekce (https://www.coi.cz), nad potravinami Státní zemědělská a potravinářská inspekce (https://www.szpi.gov.cz), nad živností příslušný živnostenský úřad a nad osobními údaji Úřad pro ochranu osobních údajů (https://uoou.gov.cz).',
        ],
      },
      {
        title: 'Závěrečná ustanovení',
        blocks: [
          'Smlouva se řídí českým právem, hlavně občanským zákoníkem a zákonem o ochraně spotřebitele.',
          `Jak zacházíme s osobními údaji, popisují Zásady ochrany osobních údajů na adrese ${config.baseUrl}/ochrana-osobnich-udaju.`,
          'Prodávající může tyto podmínky změnit. Pro každou objednávku platí podmínky ve znění ze dne objednávky.',
        ],
      },
      {
        title: 'Vzorový formulář pro odstoupení od smlouvy',
        blocks: [
          'Vyplňte a odešlete jen tehdy, když chcete od smlouvy odstoupit a nepoužijete online formulář.',
          [
            `Adresát: ${seller.name || missing('jméno prodávajícího')}, ${oneLine(seller.address) || missing('sídlo')}, ${config.shopEmail}`,
            'Oznamuji, že tímto odstupuji od smlouvy o nákupu tohoto zboží: …',
            'Číslo objednávky: …',
            'Datum objednání a datum převzetí: …',
            'Jméno a příjmení: …',
            'Adresa: …',
            'Podpis (jen u formuláře v listinné podobě): …',
            'Datum: …',
          ],
        ],
      },
    ],
  };
}

export function privacyDoc(seller: Seller, config: Config): LegalDoc {
  return {
    title: 'Ochrana osobních údajů',
    intro: `Jak internetový obchod ${config.shopName} zachází s osobními údaji zákazníků.`,
    sections: [
      {
        title: 'Kdo údaje zpracovává',
        blocks: [`Správce: ${sellerLine(seller)}. Kontakt: ${contactLine(seller, config)}.`],
      },
      {
        title: 'Jaké údaje a proč',
        blocks: [
          'Když objednáte, uložíme jméno, e-mail, doručovací adresu, objednané zboží a stav platby. Potřebujeme je, abychom objednávku doručili a poslali Vám potvrzení (plnění smlouvy, čl. 6 odst. 1 písm. b) GDPR).',
          'Zaplacené objednávky musíme uchovat kvůli účetnictví a daním (právní povinnost, čl. 6 odst. 1 písm. c) GDPR).',
          'Údaje z objednávky používáme i k vyřízení reklamace, odstoupení od smlouvy a k obraně případných nároků (oprávněný zájem, čl. 6 odst. 1 písm. f) GDPR).',
          'Údaje o platební kartě nevidíme. Zadáváte je přímo na platební bráně.',
          'Neposíláme reklamní e-maily, nevedeme zákaznické účty a neděláme profilování ani automatické rozhodování.',
        ],
      },
      {
        title: 'Jak dlouho',
        blocks: [
          'Zaplacené objednávky uchováváme tak dlouho, jak ukládají účetní a daňové předpisy, nejdéle 10 let od konce roku, ve kterém jsme je přijali.',
          'Z objednávek, které nikdo nezaplatil, smažeme jméno, e-mail a adresu do 1 roku.',
        ],
      },
      {
        title: 'Kdo údaje dostane',
        blocks: [
          [
            'provozovatel platební brány (částka, číslo objednávky a e-mail),',
            'dopravce (jméno a doručovací adresa),',
            'poskytovatel serveru a e-mailu, na kterých obchod běží,',
            'účetní nebo daňový poradce, když je to pro účetnictví nutné.',
          ],
          'Údaje neprodáváme a neposíláme mimo Evropskou unii.',
        ],
      },
      {
        title: 'Cookies',
        blocks: [
          'Obchod používá jen cookies, bez kterých nefunguje. Nepotřebují proto Váš souhlas. Nepoužíváme analytické ani reklamní cookies.',
          [
            'kb_basket – obsah košíku, 30 dní,',
            'kb_order – objednávka, která čeká na zaplacení, 30 dní,',
            'kb_admin – přihlášení majitelů do správy obchodu, jen v části /admin.',
          ],
        ],
      },
      {
        title: 'Vaše práva',
        blocks: [
          'Máte právo na přístup ke svým údajům, na jejich opravu, výmaz, omezení zpracování a přenesení. Proti zpracování z oprávněného zájmu můžete vznést námitku.',
          `Napište nám na ${config.shopEmail}. Odpovíme do 1 měsíce.`,
          'Můžete si také stěžovat u Úřadu pro ochranu osobních údajů, https://uoou.gov.cz.',
        ],
      },
    ],
  };
}

/** The document as plain text, for an email attachment. Lines wrap at 76 characters. */
export function docAsText(doc: LegalDoc): string {
  const out: string[] = [doc.title.toUpperCase(), '='.repeat(doc.title.length), '', ...wrap(doc.intro, ''), ''];
  doc.sections.forEach((section, i) => {
    const heading = `${i + 1}. ${section.title}`;
    out.push(heading, '-'.repeat(heading.length), '');
    for (const block of section.blocks) {
      if (typeof block === 'string') out.push(...wrap(block, ''));
      else for (const item of block) out.push(...wrap(item, '  - ', '    '));
      out.push('');
    }
  });
  return out.join('\n');
}

function wrap(text: string, first: string, rest = first, width = 76): string[] {
  const lines: string[] = [];
  let line = first;
  for (const word of text.split(/\s+/)) {
    const prefix = lines.length ? rest : first;
    if (line.length > prefix.length && line.length + 1 + word.length > width) {
      lines.push(line);
      line = rest + word;
    } else {
      line += (line.length > prefix.length ? ' ' : '') + word;
    }
  }
  lines.push(line);
  return lines;
}
