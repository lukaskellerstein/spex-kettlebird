// All texts of the app, in Czech, in one place (spec 001, D5).

export const t = {
  storeName: 'Kettlebird',
  storeTagline: 'Sypané čaje, konvice a šálky',

  notFoundTitle: 'Stránka nenalezena',
  notFoundText: 'Tuto stránku jsme nenašli.',
  serverErrorTitle: 'Chyba',
  serverErrorText: 'Něco se pokazilo. Zkuste to prosím znovu.',

  running: (url: string) => `Kettlebird běží na ${url}`,
  dataFile: (file: string) => `Datový soubor: ${file}`,
  dataFileTooNew: (file: string, fileVersion: number, appVersion: number) =>
    `Datový soubor ${file} je novější (verze ${fileVersion}) než tato aplikace (verze ${appVersion}). Spusťte novější verzi aplikace.`,
};
